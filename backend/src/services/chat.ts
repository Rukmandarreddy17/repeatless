import { AIService } from './ai';
import { supabase } from './db';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const geminiApiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({ apiKey: geminiApiKey });
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';

interface SearchFilters {
  sender: string | null;
  category: string | null;
  startDate: string | null;
  endDate: string | null;
  searchTerm: string | null;
  semanticQuery: string;
}

export class ChatService {
  /**
   * Use Gemini to parse user query into search parameters and semantic terms
   */
  private static async extractFilters(query: string, currentDate: string): Promise<SearchFilters> {
    if (!geminiApiKey) {
      return { sender: null, category: null, startDate: null, endDate: null, searchTerm: null, semanticQuery: query };
    }

    const systemPrompt = `You are a query analysis agent. Given a user query to search their email inbox, extract search filters in JSON format.
Only return valid JSON. Do not include any explanations, markdowns, or markdown code blocks (no \`\`\`json).

Supported keys in the JSON object:
- "sender": string or null (sender email, name, or company, e.g. "Acme Corp" or "john@acme.com")
- "category": string or null (one of: 'Newsletters', 'Job / Recruitment', 'Finance', 'Notifications', 'Personal', 'Work / Professional')
- "startDate": string or null (ISO date string. If the user mentions relative times like "this month", "past 4 days", or "this year", calculate the date based on CURRENT_DATE: ${currentDate})
- "endDate": string or null (ISO date string)
- "searchTerm": string or null (keyword to find in subject or body)
- "semanticQuery": string (best phrasings of the core search goal for a semantic search engine)

User Query: "${query}"`;

    try {
      const response = await AIService.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: systemPrompt,
        config: {
          responseMimeType: 'application/json'
        }
      }));

      const jsonText = response.text?.trim() || '{}';
      const parsed = JSON.parse(jsonText);
      return {
        sender: parsed.sender || null,
        category: parsed.category || null,
        startDate: parsed.startDate || null,
        endDate: parsed.endDate || null,
        searchTerm: parsed.searchTerm || null,
        semanticQuery: parsed.semanticQuery || query
      };
    } catch (err) {
      console.warn('Failed to parse query filters using Gemini, using fallback:', err);
      return { sender: null, category: null, startDate: null, endDate: null, searchTerm: null, semanticQuery: query };
    }
  }

  /**
   * Perform hybrid RAG retrieval from Supabase
   */
  private static async retrieveContext(userId: string, query: string): Promise<any[]> {
    const currentDate = new Date().toISOString();
    const filters = await this.extractFilters(query, currentDate);
    console.log('Extracted Filters:', filters);

    let retrievedEmails: any[] = [];

    // 1. Perform Metadata SQL query if specific filters are found
    if (filters.sender || filters.category || filters.startDate || filters.searchTerm) {
      let dbQuery = supabase
        .from('emails')
        .select('id, thread_id, subject, from_address, to_address, date, body, category, summary')
        .eq('user_id', userId);

      if (filters.category) {
        dbQuery = dbQuery.eq('category', filters.category);
      }
      if (filters.sender) {
        dbQuery = dbQuery.or(`from_address.ilike.%${filters.sender}%,subject.ilike.%${filters.sender}%`);
      }
      if (filters.startDate) {
        dbQuery = dbQuery.gte('date', filters.startDate);
      }
      if (filters.endDate) {
        dbQuery = dbQuery.lte('date', filters.endDate);
      }
      if (filters.searchTerm) {
        dbQuery = dbQuery.or(`subject.ilike.%${filters.searchTerm}%,body.ilike.%${filters.searchTerm}%`);
      }

      // Order by date to get recent relevant emails
      dbQuery = dbQuery.order('date', { ascending: false }).limit(20);

      const { data, error } = await dbQuery;
      if (error) {
        console.error('SQL query retrieval failed:', error);
      } else if (data) {
        retrievedEmails = [...data];
      }
    }

    // 2. Perform Vector Search (Cosine Similarity)
    try {
      const embedding = await AIService.getEmbedding(filters.semanticQuery);
      
      const { data: vectorData, error: vectorError } = await supabase.rpc('match_emails', {
        query_embedding: embedding,
        match_threshold: 0.2, // lowered threshold to capture broad concepts
        match_count: 15,
        filter_user_id: userId
      });

      if (vectorError) {
        console.error('Vector search retrieval failed:', vectorError);
      } else if (vectorData) {
        // Merge without duplicates
        const existingIds = new Set(retrievedEmails.map(e => e.id));
        for (const email of vectorData) {
          if (!existingIds.has(email.id)) {
            retrievedEmails.push(email);
          }
        }
      }
    } catch (err) {
      console.error('Vector retrieval error:', err);
    }

    // Sort combined list by date (most recent first)
    return retrievedEmails.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 25);
  }

  /**
   * Main entrypoint to answer user chat queries using the RAG pipeline
   */
  static async answerQuery(userId: string, query: string, history: { role: string; content: string }[]): Promise<{ answer: string; sources: any[] }> {
    try {
      // 1. Retrieve relevant emails
      const emails = await this.retrieveContext(userId, query);
      
      if (emails.length === 0) {
        return {
          answer: "I couldn't find any relevant emails in your inbox matching your request.",
          sources: []
        };
      }

      // 2. Formulate emails context string
      const formattedEmails = emails
        .map((e, idx) => `[Email #${idx + 1}]
ID: ${e.id}
ThreadID: ${e.thread_id}
Date: ${new Date(e.date).toLocaleDateString()} ${new Date(e.date).toLocaleTimeString()}
From: ${e.from_address}
To: ${e.to_address}
Subject: ${e.subject}
Summary: ${e.summary || 'N/A'}
Body Snippet: ${e.body ? e.body.substring(0, 1500) : e.summary || ''}`)
        .join('\n\n---\n\n');

      // 3. Format chat history
      const formattedHistory = history
        .map(h => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
        .join('\n');

      // 4. Construct prompt for Gemini
      const prompt = `You are a knowledgeable AI Gmail Assistant. Below is the user's search query, their conversational chat history, and the relevant emails retrieved from their inbox database.

Your task is to answer the user's query based ONLY on the provided email context.

Rules:
1. Ground your answers strictly in the context. If the context does not contain the answer, state: "I couldn't find any information about that in your emails." Do NOT make up facts or use external knowledge.
2. Maintain Source Clarity: For every fact, summary, or listing, you MUST attribute the source using the exact format: [Email: "Subject", From: "Sender", Date: "YYYY-MM-DD", ID: "email_id"]. Always cite the email ID and Subject so the user knows where the information came from.
3. Group and synthesize. If multiple emails discuss the same project, application, or topic, summarize across them coherently.
4. Keep the answer professional, structured, and easy to read.

Emails Context:
${formattedEmails}

Chat History:
${formattedHistory}

User Query: "${query}"

Assistant Response:`;

      const response = await AIService.runWithRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt
      }));

      const answer = response.text?.trim() || "No response generated.";

      // 5. Gather sources referenced in the answer (filtering emails by what was actually cited or simply what was retrieved)
      // We will return the emails that were retrieved as the sources
      const sources = emails.map(e => ({
        id: e.id,
        thread_id: e.thread_id,
        subject: e.subject,
        from: e.from_address,
        date: e.date,
        category: e.category
      }));

      return { answer, sources };
    } catch (error: any) {
      console.error('Error in chat service answerQuery:', error.message || error);
      throw error;
    }
  }
}
