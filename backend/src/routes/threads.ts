import { Router, Request, Response } from 'express';
import { supabase } from '../services/db';
import { AIService } from '../services/ai';
import { GmailService } from '../services/gmail';

const router = Router();

/**
 * GET /api/threads
 * Query: userId
 * Fetches all threads sorted by last updated
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  const userId = req.query.userId as string;
  if (!userId) {
    res.status(400).json({ error: 'userId is required' });
    return;
  }

  try {
    const { data: threads, error } = await supabase
      .from('threads')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(threads || []);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/threads/:threadId
 * Query: userId
 * Fetches detailed messages for a specific thread
 */
router.get('/:threadId', async (req: Request, res: Response): Promise<void> => {
  const { threadId } = req.params;
  const userId = req.query.userId as string;

  if (!userId) {
    res.status(400).json({ error: 'userId is required' });
    return;
  }

  try {
    // 1. Fetch thread details
    const { data: thread, error: threadErr } = await supabase
      .from('threads')
      .select('*')
      .eq('id', threadId)
      .single();

    if (threadErr) {
      res.status(404).json({ error: 'Thread not found' });
      return;
    }

    // 2. Fetch all messages in the thread
    const { data: messages, error: messagesErr } = await supabase
      .from('emails')
      .select('*')
      .eq('thread_id', threadId)
      .eq('user_id', userId)
      .order('date', { ascending: true });

    if (messagesErr) {
      res.status(500).json({ error: messagesErr.message });
      return;
    }

    res.json({
      thread,
      messages: messages || []
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/threads/:threadId/draft-reply
 * Body: { userId, prompt }
 * Drafts an AI-generated reply in the context of the thread history
 */
router.post('/:threadId/draft-reply', async (req: Request, res: Response): Promise<void> => {
  const { threadId } = req.params;
  const { userId, prompt } = req.body;

  if (!userId || !prompt) {
    res.status(400).json({ error: 'userId and prompt are required' });
    return;
  }

  try {
    // 1. Fetch thread subject
    const { data: thread } = await supabase
      .from('threads')
      .select('subject')
      .eq('id', threadId)
      .single();

    const subject = thread?.subject || '';

    // 2. Fetch existing thread emails (sorted chronologically) to build history context
    const { data: emails, error } = await supabase
      .from('emails')
      .select('from_address, date, body')
      .eq('thread_id', threadId)
      .eq('user_id', userId)
      .order('date', { ascending: true });

    if (error || !emails || emails.length === 0) {
      res.status(404).json({ error: 'No emails found in this thread to draft a reply for.' });
      return;
    }

    const messages = emails.map(e => ({
      from: e.from_address || 'Unknown',
      date: new Date(e.date).toLocaleDateString(),
      body: e.body || ''
    }));

    // 3. Generate draft
    const draft = await AIService.generateReplyDraft(prompt, subject, messages);
    res.json({ draft });
  } catch (err: any) {
    console.error('Draft reply generation error:', err);
    res.status(500).json({ error: err.message || 'Error generating AI reply draft.' });
  }
});

/**
 * POST /api/threads/:threadId/send-reply
 * Body: { userId, replyText }
 * Sends a reply message to the thread
 */
router.post('/:threadId/send-reply', async (req: Request, res: Response): Promise<void> => {
  const { threadId } = req.params;
  const { userId, replyText } = req.body;

  if (!userId || !replyText) {
    res.status(400).json({ error: 'userId and replyText are required' });
    return;
  }

  try {
    const response = await GmailService.sendThreadReply(userId, threadId, replyText);
    res.json({ success: true, data: response });
  } catch (err: any) {
    console.error('Send reply error:', err);
    res.status(500).json({ error: err.message || 'Error sending reply to thread.' });
  }
});

export default router;
