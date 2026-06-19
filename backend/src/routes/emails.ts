import { Router, Request, Response } from 'express';
import { supabase } from '../services/db';
import { AIService } from '../services/ai';
import { GmailService } from '../services/gmail';

const router = Router();

/**
 * POST /api/emails/compose-draft
 * Body: { userId, prompt }
 * Generates an AI draft for a new email
 */
router.post('/compose-draft', async (req: Request, res: Response): Promise<void> => {
  const { userId, prompt } = req.body;

  if (!userId || !prompt) {
    res.status(400).json({ error: 'userId and prompt are required' });
    return;
  }

  try {
    const draft = await AIService.generateNewEmailDraft(prompt);
    res.json({ draft });
  } catch (err: any) {
    console.error('Compose draft generation error:', err);
    res.status(500).json({ error: err.message || 'Error generating email draft.' });
  }
});

/**
 * POST /api/emails/send
 * Body: { userId, to, subject, body }
 * Sends a new email out from Gmail
 */
router.post('/send', async (req: Request, res: Response): Promise<void> => {
  const { userId, to, subject, body } = req.body;

  if (!userId || !to || !subject || !body) {
    res.status(400).json({ error: 'userId, to, subject, and body are required' });
    return;
  }

  try {
    const response = await GmailService.sendNewEmail(userId, to, subject, body);
    res.json({ success: true, data: response });
  } catch (err: any) {
    console.error('Send email error:', err);
    res.status(500).json({ error: err.message || 'Error sending email.' });
  }
});

/**
 * GET /api/emails/newsletter-digest
 * Query: userId
 * Fetches newsletters from the past 4 days and uses AI to deduplicate and format a clean digest
 */
router.get('/newsletter-digest', async (req: Request, res: Response): Promise<void> => {
  const userId = req.query.userId as string;

  if (!userId) {
    res.status(400).json({ error: 'userId is required' });
    return;
  }

  try {
    const fourDaysAgo = new Date();
    fourDaysAgo.setDate(fourDaysAgo.getDate() - 4);

    // Fetch Newsletter emails from last 4 days
    const { data: newsletters, error } = await supabase
      .from('emails')
      .select('subject, from_address, date, body')
      .eq('user_id', userId)
      .eq('category', 'Newsletters')
      .gte('date', fourDaysAgo.toISOString())
      .order('date', { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    if (!newsletters || newsletters.length === 0) {
      res.json({ digest: 'No newsletter items found in the past 4 days.' });
      return;
    }

    // Map newsletters database fields to AI service expected fields
    const mappedNewsletters = newsletters.map((n: any) => ({
      subject: n.subject || '',
      from: n.from_address || '',
      date: n.date ? new Date(n.date).toISOString() : '',
      body: n.body || ''
    }));

    // Call semantic deduplication and curation
    const digest = await AIService.deduplicateNewsletters(mappedNewsletters);
    res.json({ digest });
  } catch (err: any) {
    console.error('Newsletter digest error:', err);
    res.status(500).json({ error: err.message || 'Error generating newsletter digest.' });
  }
});

export default router;
