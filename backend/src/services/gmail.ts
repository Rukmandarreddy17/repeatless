import { google } from 'googleapis';
import { supabase } from './db';
import { AIService } from './ai';
import pLimit from 'p-limit';
import dotenv from 'dotenv';

dotenv.config();

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/api/auth/callback';

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/userinfo.email'
];

export class GmailService {
  /**
   * Get configured OAuth2 client
   */
  static getOAuthClient(): any {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
      console.warn('Warning: Google Client ID or Secret is missing from environment variables.');
    }
    return new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);
  }

  /**
   * Generate Auth URL for OAuth 2.0 consent screen
   */
  static getAuthUrl(userId: string): string {
    const oauth2Client = this.getOAuthClient();
    return oauth2Client.generateAuthUrl({
      access_type: 'offline', // retrieves refresh token
      prompt: 'consent',     // forces consent screen to retrieve refresh token
      scope: SCOPES,
      state: userId           // pass user ID as state to link account in callback
    });
  }

  /**
   * Exchange OAuth code for tokens and store them in the database
   */
  static async handleAuthCallback(code: string, userId: string): Promise<string> {
    const oauth2Client = this.getOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    // Get user's email address from Google
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();
    const gmailEmail = userInfo.data.email || '';

    // 1. Create/Update Profile in Supabase
    const { error: profileError } = await supabase
      .from('profiles')
      .upsert({ id: userId, email: gmailEmail }, { onConflict: 'id' });

    if (profileError) {
      console.error('Error upserting profile:', profileError);
      throw profileError;
    }

    // 2. Store Gmail Credentials
    const expiryDate = tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null;
    const { error: credsError } = await supabase
      .from('gmail_credentials')
      .upsert({
        user_id: userId,
        access_token: tokens.access_token!,
        refresh_token: tokens.refresh_token || null, // refresh token is only sent on first consent
        token_expiry: expiryDate,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' });

    if (credsError) {
      console.error('Error storing credentials:', credsError);
      throw credsError;
    }

    return gmailEmail;
  }

  /**
   * Ensure user's access token is valid (refresh if expired)
   */
  static async getFreshClient(userId: string): Promise<any> {
    // 1. Fetch credentials from DB
    const { data: creds, error } = await supabase
      .from('gmail_credentials')
      .select('access_token, refresh_token, token_expiry')
      .eq('user_id', userId)
      .single();

    if (error || !creds) {
      throw new Error(`Gmail credentials not found for user: ${userId}`);
    }

    const oauth2Client = this.getOAuthClient();
    oauth2Client.setCredentials({
      access_token: creds.access_token,
      refresh_token: creds.refresh_token,
      expiry_date: creds.token_expiry ? new Date(creds.token_expiry).getTime() : undefined
    });

    // Check if token is expired or expires in next 60 seconds
    const isExpired = creds.token_expiry ? new Date(creds.token_expiry).getTime() <= (Date.now() + 60000) : true;

    if (isExpired && creds.refresh_token) {
      console.log(`Refreshing expired Gmail token for user: ${userId}`);
      try {
        const { credentials } = await oauth2Client.refreshAccessToken();
        oauth2Client.setCredentials(credentials);

        // Update database with new token
        const expiryDate = credentials.expiry_date ? new Date(credentials.expiry_date).toISOString() : null;
        
        const updateData: any = {
          access_token: credentials.access_token!,
          updated_at: new Date().toISOString()
        };
        if (expiryDate) updateData.token_expiry = expiryDate;
        if (credentials.refresh_token) updateData.refresh_token = credentials.refresh_token;

        await supabase
          .from('gmail_credentials')
          .update(updateData)
          .eq('user_id', userId);
      } catch (refreshErr: any) {
        console.error('Error refreshing Google token:', refreshErr.message || refreshErr);
        throw refreshErr;
      }
    }

    return google.gmail({ version: 'v1', auth: oauth2Client });
  }

  /**
   * Helper function to execute API calls with exponential backoff on 429 rate limit
   */
  private static async runWithRetry<T>(fn: () => Promise<T>, retries = 5, delay = 1000): Promise<T> {
    try {
      return await fn();
    } catch (error: any) {
      const isRateLimit = error.status === 429 || error.code === 429 || error.message?.includes('429');
      if (retries > 0 && isRateLimit) {
        console.warn(`Gmail API rate limit hit (429). Retrying in ${delay}ms... (${retries} retries left)`);
        await new Promise(resolve => setTimeout(resolve, delay));
        return this.runWithRetry(fn, retries - 1, delay * 2);
      }
      throw error;
    }
  }

  /**
   * Sync inbox messages and threads into Supabase
   */
  static async syncInbox(userId: string, maxEmailsToSync = 200): Promise<{ synced: number; skipped: number }> {
    console.log(`Sync started for user: ${userId}. Max emails to sync: ${maxEmailsToSync}`);
    
    // 1. Get fresh Gmail API client
    const gmail = await this.getFreshClient(userId);

    // 2. Fetch last sync timestamp from profile
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('last_sync_time')
      .eq('id', userId)
      .single();

    if (profileError || !profile) {
      throw new Error(`Profile not found for user: ${userId}`);
    }

    const lastSync = profile.last_sync_time ? new Date(profile.last_sync_time) : null;
    
    // 3. Construct Gmail search query (Incremental Sync)
    // Synchronize only INBOX emails. If incremental sync, restrict to emails after the last sync date.
    let query = 'label:INBOX';
    if (lastSync) {
      // Add a 5-minute overlap buffer to catch edge cases
      const epochSeconds = Math.floor((lastSync.getTime() - 300000) / 1000);
      query += ` after:${epochSeconds}`;
    }
    
    console.log(`Gmail Query: "${query}"`);

    // 4. Retrieve list of messages (handle pagination)
    let messageSummaries: any[] = [];
    let nextPageToken: string | undefined = undefined;

    try {
      do {
        const listParams: any = {
          userId: 'me',
          q: query,
          maxResults: 100
        };
        if (nextPageToken) listParams.pageToken = nextPageToken;

        const response: any = await this.runWithRetry(() => 
          gmail.users.messages.list(listParams)
        );

        if (response.data.messages) {
          messageSummaries = [...messageSummaries, ...response.data.messages];
        }
        
        nextPageToken = response.data.nextPageToken;

        if (messageSummaries.length >= maxEmailsToSync) {
          messageSummaries = messageSummaries.slice(0, maxEmailsToSync);
          break;
        }
      } while (nextPageToken);
    } catch (err: any) {
      console.error('Error listing Gmail messages:', err.message || err);
      throw err;
    }

    console.log(`Found ${messageSummaries.length} potential messages to sync.`);
    if (messageSummaries.length === 0) {
      // Update last sync time anyway
      await supabase.from('profiles').update({ last_sync_time: new Date().toISOString() }).eq('id', userId);
      return { synced: 0, skipped: 0 };
    }

    // 5. Filter out emails that are already in the database to prevent redundant API/AI calls
    const messageIds = messageSummaries.map(m => m.id);
    const { data: existingEmails, error: dbCheckError } = await supabase
      .from('emails')
      .select('id')
      .in('id', messageIds);

    if (dbCheckError) {
      console.error('DB check failed:', dbCheckError);
    }

    const existingIds = new Set(existingEmails?.map(e => e.id) || []);
    const messagesToFetch = messageSummaries.filter(m => !existingIds.has(m.id));
    const skippedCount = messageSummaries.length - messagesToFetch.length;

    console.log(`Skipping ${skippedCount} emails already stored. Processing ${messagesToFetch.length} new emails.`);

    if (messagesToFetch.length === 0) {
      // Update last sync time
      await supabase.from('profiles').update({ last_sync_time: new Date().toISOString() }).eq('id', userId);
      return { synced: 0, skipped: skippedCount };
    }

    // 6. Fetch details for new emails sequentially with a delay to stay within Gemini free tier API limits (15 RPM)
    const limit = pLimit(1); 
    const updatedThreadIds = new Set<string>();

    const tasks = messagesToFetch.map((msgSummary, index) => {
      return limit(async () => {
        try {
          // Add a 2500ms spacing delay between email processing tasks to stay under free tier rate limits
          if (index > 0) {
            await new Promise(resolve => setTimeout(resolve, 2500));
          }
          // Fetch full email message
          const msg: any = await this.runWithRetry(() => 
            gmail.users.messages.get({ userId: 'me', id: msgSummary.id, format: 'full' })
          );

          const payload = msg.data.payload;
          const headers = payload?.headers || [];

          // Extract Headers
          const getHeader = (name: string) => headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';
          
          const subject = getHeader('subject');
          const from = getHeader('from');
          const to = getHeader('to');
          const dateStr = getHeader('date');
          const messageIdHeader = getHeader('message-id');
          const referencesHeader = getHeader('references');

          const date = dateStr ? new Date(dateStr) : new Date();
          const snippet = msg.data.snippet || '';
          const body = this.parseEmailBody(payload) || snippet;
          const labelIds = msg.data.labelIds || [];
          const threadId = msg.data.threadId!;

          // AI Operations:
          // A. Categorization (NVIDIA NIM with fallback)
          const category = await AIService.categorizeEmail(subject, from, snippet);

          // B. Summarization (Gemini)
          const summary = await AIService.summarizeEmail(subject, from, body);

          // C. Save Thread if not exists
          const { error: threadError } = await supabase
            .from('threads')
            .upsert({
              id: threadId,
              user_id: userId,
              subject: subject || '(No Subject)',
              updated_at: date.toISOString()
            }, { onConflict: 'id' });

          if (threadError) console.error('Thread upsert failed:', threadError);

          // D. Save Email Details in DB
          const { error: emailInsertError } = await supabase
            .from('emails')
            .insert({
              id: msgSummary.id,
              thread_id: threadId,
              user_id: userId,
              subject,
              from_address: from,
              to_address: to,
              date: date.toISOString(),
              body,
              snippet,
              label_ids: labelIds,
              category,
              summary,
              message_id_header: messageIdHeader,
              references_header: referencesHeader
            });

          if (emailInsertError) {
            console.error(`Email insert failed for ${msgSummary.id}:`, emailInsertError);
            return false;
          }

          // E. Generate & Store Text Vector Embedding for RAG
          // We embed a combination of metadata and email text
          const textToEmbed = `Subject: ${subject}\nFrom: ${from}\nCategory: ${category}\nSummary: ${summary}\nContent:\n${body.substring(0, 2500)}`;
          
          // Chunk long emails simply if necessary, here we embed up to 2500 chars (standard size)
          const embedding = await AIService.getEmbedding(textToEmbed);

          const { error: embError } = await supabase
            .from('email_embeddings')
            .insert({
              email_id: msgSummary.id,
              user_id: userId,
              content: textToEmbed,
              embedding,
              metadata: { thread_id: threadId, subject, date: date.toISOString() }
            });

          if (embError) console.error(`Embedding storage failed for ${msgSummary.id}:`, embError);

          updatedThreadIds.add(threadId);
          return true;
        } catch (err: any) {
          console.error(`Failed to process email ${msgSummary.id}:`, err.message || err);
          return false;
        }
      });
    });

    const results = await Promise.all(tasks);
    const successfullySynced = results.filter(r => r === true).length;

    // 7. Update thread summaries for all affected threads
    console.log(`Sync complete. Updating summaries for ${updatedThreadIds.size} thread(s)...`);
    for (const threadId of updatedThreadIds) {
      try {
        // Fetch all emails in thread sorted chronologically
        const { data: threadEmails, error } = await supabase
          .from('emails')
          .select('from_address, date, body, subject')
          .eq('thread_id', threadId)
          .order('date', { ascending: true });

        if (error || !threadEmails || threadEmails.length === 0) continue;

        const subject = threadEmails[0].subject || '(No Subject)';
        const formattedMsgs = threadEmails.map(e => ({
          from: e.from_address || 'Unknown',
          date: new Date(e.date).toISOString(),
          body: e.body || ''
        }));

        // Generate thread summary
        const threadSummary = await AIService.summarizeThread(subject, formattedMsgs);

        // Update the thread in DB
        await supabase
          .from('threads')
          .update({
            summary: threadSummary,
            updated_at: new Date(threadEmails[threadEmails.length - 1].date).toISOString()
          })
          .eq('id', threadId);

      } catch (threadErr: any) {
        console.error(`Failed to update summary for thread ${threadId}:`, threadErr.message || threadErr);
      }
    }

    // 8. Update Profile last_sync_time
    await supabase
      .from('profiles')
      .update({ last_sync_time: new Date().toISOString() })
      .eq('id', userId);

    return { synced: successfullySynced, skipped: skippedCount };
  }

  /**
   * Helper to strip HTML tags, script, and style blocks, and decode entities
   */
  private static cleanHtml(html: string): string {
    if (!html) return '';
    // 1. Remove style and script tags and their contents
    let text = html.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, '');
    // 2. Remove all HTML tags
    text = text.replace(/<[^>]*>?/gm, '');
    // 3. Decode basic HTML entities
    text = text.replace(/&nbsp;/g, ' ')
               .replace(/&amp;/g, '&')
               .replace(/&lt;/g, '<')
               .replace(/&gt;/g, '>')
               .replace(/&quot;/g, '"')
               .replace(/&#39;/g, "'")
               .replace(/&apos;/g, "'");
    // 4. Collapse multiple blank lines/spaces
    return text.replace(/\r\n/g, '\n').replace(/\n\s*\n/g, '\n\n').trim();
  }

  /**
   * Helper to parse email payload body
   */
  private static parseEmailBody(payload: any): string {
    if (!payload) return '';
    
    // Simple single-part message
    if (payload.body && payload.body.data) {
      const rawBody = Buffer.from(payload.body.data, 'base64').toString('utf-8');
      const isHtml = payload.mimeType === 'text/html' || rawBody.trim().startsWith('<') || rawBody.toLowerCase().includes('<!doctype');
      return isHtml ? this.cleanHtml(rawBody) : rawBody;
    }

    let textBody = '';

    // Multipart message
    if (payload.parts) {
      for (const part of payload.parts) {
        if (part.mimeType === 'text/plain' && part.body && part.body.data) {
          const raw = Buffer.from(part.body.data, 'base64').toString('utf-8');
          const isHtml = raw.trim().startsWith('<') || raw.toLowerCase().includes('<!doctype') || raw.toLowerCase().includes('<html');
          textBody += (isHtml ? this.cleanHtml(raw) : raw) + '\n';
        } else if (part.mimeType === 'text/html' && !textBody && part.body && part.body.data) {
          // Fallback to html if plain text not fetched yet, clean tags
          const html = Buffer.from(part.body.data, 'base64').toString('utf-8');
          textBody += this.cleanHtml(html) + '\n';
        } else if (part.parts) {
          textBody += this.parseEmailBody(part) + '\n';
        }
      }
    }

    return textBody.trim();
  }

  /**
   * Send a new email or draft
   */
  static async sendNewEmail(userId: string, to: string, subject: string, body: string): Promise<any> {
    const gmail = await this.getFreshClient(userId);

    const mimeMessage = [
      `To: ${to}`,
      `Subject: ${subject}`,
      'Content-Type: text/plain; charset="utf-8"',
      'MIME-Version: 1.0',
      '',
      body
    ].join('\r\n');

    const base64EncodedEmail = Buffer.from(mimeMessage)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    try {
      const response: any = await this.runWithRetry(() => 
        gmail.users.messages.send({
          userId: 'me',
          requestBody: {
            raw: base64EncodedEmail
          }
        })
      );
      return response.data;
    } catch (err: any) {
      console.error('Error sending email:', err.message || err);
      throw err;
    }
  }

  /**
   * Send a thread-aware reply preserving headers
   */
  static async sendThreadReply(userId: string, threadId: string, replyText: string): Promise<any> {
    const gmail = await this.getFreshClient(userId);

    // 1. Get the original thread messages to determine headers
    let threadResponse: any;
    try {
      threadResponse = await this.runWithRetry(() => 
        gmail.users.threads.get({
          userId: 'me',
          id: threadId,
          format: 'full'
        })
      );
    } catch (err: any) {
      console.error(`Failed to fetch original thread ${threadId}:`, err.message || err);
      throw err;
    }

    const messages = threadResponse.data.messages || [];
    if (messages.length === 0) {
      throw new Error(`No messages found in thread ${threadId}`);
    }

    // Latest message is at the end of the array
    const latestMessage = messages[messages.length - 1];
    const latestHeaders = latestMessage.payload?.headers || [];

    const getHeader = (name: string) => latestHeaders.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

    // Original identifiers for threading
    const messageId = getHeader('message-id'); // e.g. <abc1234@mail.gmail.com>
    const references = getHeader('references') || '';
    const originalSubject = getHeader('subject');
    const originalFrom = getHeader('from'); // recipient of our reply
    const originalTo = getHeader('to');

    // Build the References header (concat latest Message-ID)
    const newReferences = references 
      ? `${references} ${messageId}`.trim() 
      : messageId;

    // Subject must start with Re:
    const newSubject = originalSubject.toLowerCase().startsWith('re:')
      ? originalSubject
      : `Re: ${originalSubject}`;

    // Extract raw email address from sender header (e.g. John Doe <john@gmail.com> -> john@gmail.com)
    let toAddress = originalFrom;
    const emailMatch = originalFrom.match(/<([^>]+)>/);
    if (emailMatch) {
      toAddress = emailMatch[1];
    }

    // Build MIME raw message
    const mimeMessage = [
      `To: ${toAddress}`,
      `Subject: ${newSubject}`,
      `In-Reply-To: ${messageId}`,
      `References: ${newReferences}`,
      'Content-Type: text/plain; charset="utf-8"',
      'MIME-Version: 1.0',
      '',
      replyText
    ].join('\r\n');

    const base64EncodedEmail = Buffer.from(mimeMessage)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    try {
      const response: any = await this.runWithRetry(() => 
        gmail.users.messages.send({
          userId: 'me',
          requestBody: {
            raw: base64EncodedEmail,
            threadId: threadId // link to same thread
          }
        })
      );
      
      // Update thread timestamp in local DB
      await supabase
        .from('threads')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', threadId);

      return response.data;
    } catch (err: any) {
      console.error('Error sending thread reply:', err.message || err);
      throw err;
    }
  }
}
