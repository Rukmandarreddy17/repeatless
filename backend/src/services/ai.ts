import { GoogleGenAI } from '@google/genai';
import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

// Initialize the Gemini AI SDK
const geminiApiKey = process.env.GEMINI_API_KEY || '';
if (!geminiApiKey) {
  console.warn('Warning: GEMINI_API_KEY is missing from environment variables.');
}

const ai = new GoogleGenAI({ apiKey: geminiApiKey });

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
const EMBEDDING_MODEL = 'gemini-embedding-001';
const NVIDIA_API_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const DEFAULT_NVIDIA_MODEL = process.env.NVIDIA_NIM_MODEL || 'meta/llama-3.1-8b-instruct';

export class AIService {
  public static async runWithRetry<T>(fn: () => Promise<T>, retries = 8, delay = 3000): Promise<T> {
    try {
      return await fn();
    } catch (error: any) {
      const isRateLimitOrUnavailable = 
        error.status === 429 || 
        error.status === 503 || 
        error.code === 429 || 
        error.code === 503 || 
        error.message?.includes('429') || 
        error.message?.includes('503') || 
        error.message?.includes('RESOURCE_EXHAUSTED') || 
        error.message?.includes('UNAVAILABLE');

      if (retries > 0 && isRateLimitOrUnavailable) {
        console.warn(`Gemini API rate limit or demand spike hit (${error.status || error.code || 'UNAVAILABLE'}). Retrying in ${delay}ms... (${retries} retries left)`);
        await new Promise(resolve => setTimeout(resolve, delay));
        return this.runWithRetry(fn, retries - 1, delay * 2);
      }
      throw error;
    }
  }

  /**
   * Generate vector embeddings for a given text using Gemini text-embedding-004 (768 dimensions)
   */
  static async getEmbedding(text: string): Promise<number[]> {
    if (!geminiApiKey) throw new Error('GEMINI_API_KEY is not configured.');
    try {
      const response = await this.runWithRetry(() => ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: text,
        config: {
          outputDimensionality: 768
        }
      }));

      const resAny = response as any;
      const values = resAny.embedding?.values || resAny.embeddings?.[0]?.values;
      if (values) {
        return values;
      }
      throw new Error('Failed to retrieve embedding values from Gemini response.');
    } catch (error: any) {
      console.error('Error generating embedding:', error.message || error);
      throw error;
    }
  }

  /**
   * Categorize an email into one of the standard taxonomy classes
   * Uses NVIDIA NIM (Llama 3) with a fallback to Gemini.
   */
  static async categorizeEmail(subject: string, from: string, snippet: string): Promise<string> {
    const categories = ['Newsletters', 'Job / Recruitment', 'Finance', 'Notifications', 'Personal', 'Work / Professional'];
    const systemPrompt = `You are a precise email classifier. You must categorize the email into exactly one of these categories:
- 'Newsletters': Subscription-based content, articles, newsletters, digests.
- 'Job / Recruitment': Job applications, offers, rejections, recruiter contacts, interview requests.
- 'Finance': Invoices, receipts, bank alerts, subscription charges, bills, payment confirmations.
- 'Notifications': System alerts, security notifications, OTPs, platform updates, password resets.
- 'Personal': Direct human-to-human personal/casual messages.
- 'Work / Professional': Project discussions, client meetings, business coordination, team communications.

Output ONLY the category name. Do not include explanations, punctuation, formatting, or markdown. Output exactly one of: Newsletters, Job / Recruitment, Finance, Notifications, Personal, Work / Professional.`;

    const userPrompt = `Subject: ${subject}\nFrom: ${from}\nSnippet: ${snippet}`;

    // 1. Try NVIDIA NIM (Required Secondary AI Model)
    const nvidiaKey = process.env.NVIDIA_NIM_API_KEY || '';
    if (nvidiaKey) {
      try {
        const response = await axios.post(
          NVIDIA_API_URL,
          {
            model: DEFAULT_NVIDIA_MODEL,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt }
            ],
            temperature: 0.1,
            max_tokens: 15
          },
          {
            headers: {
              Authorization: `Bearer ${nvidiaKey}`,
              'Content-Type': 'application/json'
            },
            timeout: 5000 // 5 seconds timeout
          }
        );

        const category = response.data?.choices?.[0]?.message?.content?.trim();
        if (category && categories.includes(category)) {
          return category;
        }
        
        // Match partial if exact match failed
        const matched = categories.find(c => category.toLowerCase().includes(c.toLowerCase()));
        if (matched) return matched;
      } catch (err: any) {
        console.warn('NVIDIA NIM categorization failed, falling back to Gemini:', err.message || err);
      }
    }

    // 2. Fallback to Gemini
    try {
      const response = await this.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `${systemPrompt}\n\nEmail to classify:\n${userPrompt}`,
      }));

      const category = response.text?.trim() || 'Work / Professional';
      const matched = categories.find(c => category.toLowerCase().includes(c.toLowerCase()));
      return matched || 'Work / Professional';
    } catch (error: any) {
      console.error('Gemini classification fallback failed:', error.message || error);
      return 'Work / Professional'; // default fallback
    }
  }

  /**
   * Generate a summary of a single email
   */
  static async summarizeEmail(subject: string, from: string, body: string): Promise<string> {
    if (!geminiApiKey) return 'AI key not configured.';
    try {
      const prompt = `Summarize this email in a single concise sentence focusing on the main purpose or action items. Do not use conversational filler (like "This email is about...").
      
Sender: ${from}
Subject: ${subject}
Body: ${body.substring(0, 5000)}`;

      const response = await this.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt
      }));

      return response.text?.trim() || 'No summary generated.';
    } catch (error: any) {
      console.error('Error summarizing email:', error.message || error);
      return 'Error generating email summary.';
    }
  }

  /**
   * Generate a summary of an entire thread
   */
  static async summarizeThread(subject: string, messages: { from: string; date: string; body: string }[]): Promise<string> {
    if (!geminiApiKey) return 'AI key not configured.';
    try {
      const formattedMessages = messages
        .map((m, idx) => `[Message ${idx + 1}] Date: ${m.date}\nFrom: ${m.from}\nContent:\n${m.body.substring(0, 1000)}`)
        .join('\n\n');

      const prompt = `You are an AI assistant. Below is a chronological list of emails in a thread. Synthesize them into a concise summary (1-3 sentences) representing the complete conversation arc, key decisions made, and any open action items.
      
Thread Subject: ${subject}
 
Emails:
${formattedMessages}`;

      const response = await this.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt
      }));

      return response.text?.trim() || 'No thread summary generated.';
    } catch (error: any) {
      console.error('Error summarizing thread:', error.message || error);
      return 'Error generating thread summary.';
    }
  }

  /**
   * Generate a draft for a new email
   */
  static async generateNewEmailDraft(prompt: string): Promise<string> {
    if (!geminiApiKey) throw new Error('GEMINI_API_KEY is not configured.');
    try {
      const response = await this.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `Write a professional email based on the following instructions. Provide ONLY the email content, including subject line and placeholders. Do not add intro/outro comments.
        
Instructions: ${prompt}`
      }));

      return response.text?.trim() || '';
    } catch (error: any) {
      console.error('Error drafting new email:', error.message || error);
      throw error;
    }
  }

  /**
   * Generate a reply draft based on thread history
   */
  static async generateReplyDraft(prompt: string, threadSubject: string, messages: { from: string; date: string; body: string }[]): Promise<string> {
    if (!geminiApiKey) throw new Error('GEMINI_API_KEY is not configured.');
    try {
      const formattedMessages = messages
        .map((m, idx) => `[Message ${idx + 1}] Date: ${m.date}\nFrom: ${m.from}\nContent: ${m.body.substring(0, 1000)}`)
        .join('\n\n');

      const fullPrompt = `You are drafting a professional reply to an email thread. Below is the thread history. Write a professional reply based on the user's short prompt.
      
Rules:
- Write ONLY the reply body. Do not write subject lines or signatures unless requested.
- Keep it highly contextual to what has been said before.
- Ensure the tone matches the context.

User Prompt for reply: "${prompt}"

Thread Subject: ${threadSubject}
Thread History:
${formattedMessages}`;

      const response = await this.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: fullPrompt
      }));

      return response.text?.trim() || '';
    } catch (error: any) {
      console.error('Error drafting reply email:', error.message || error);
      throw error;
    }
  }

  /**
   * Deduplicate newsletter items semantically
   */
  static async deduplicateNewsletters(newsletters: { subject: string; from: string; date: string; body: string }[]): Promise<string> {
    if (!geminiApiKey) return 'AI key not configured.';
    try {
      const formattedNewsletters = newsletters
        .map((n, idx) => `[Source ${idx + 1}] Date: ${n.date}\nFrom: ${n.from}\nSubject: ${n.subject}\nContent Snippet:\n${n.body.substring(0, 1500)}`)
        .join('\n\n');

      const prompt = `You are an AI newsletter curator. Below is a set of newsletter emails from the past few days.
Extract the key news stories, articles, and product announcements.
Identify duplicate or highly similar stories covering the same event/news item across different newsletters.
Deduplicate them and synthesize them into a clean, unified, and organized markdown list of news items.

Format each unique item as follows:
### [Story Title / Headline]
- **Summary**: A concise 1-2 sentence description of the news item.
- **Attribution**: A list of source newsletters that reported this story (e.g. "[1] TechCrunch, [2] TLDR Newsletter").

Do not list any duplicate items. Group related topics. If there are no news items, say "No major newsletter topics found."

Newsletters:
${formattedNewsletters}`;

      const response = await this.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt
      }));

      return response.text?.trim() || 'No digest generated.';
    } catch (error: any) {
      console.error('Error deduplicating newsletters:', error.message || error);
      return 'Error Curating Newsletter Digest.';
    }
  }
}
