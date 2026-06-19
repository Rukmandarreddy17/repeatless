import { Router, Request, Response } from 'express';
import { GmailService } from '../services/gmail';
import { supabase } from '../services/db';

const router = Router();

/**
 * GET /api/auth/url
 * Query: userId
 * Generates the Google OAuth authorization URL
 */
router.get('/url', (req: Request, res: Response): void => {
  const userId = req.query.userId as string;
  if (!userId) {
    res.status(400).json({ error: 'userId is required' });
    return;
  }

  try {
    const authUrl = GmailService.getAuthUrl(userId);
    res.json({ url: authUrl });
  } catch (error: any) {
    console.error('Error generating auth url:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/**
 * GET /api/auth/callback
 * Redirect endpoint from Google OAuth
 */
router.get('/callback', async (req: Request, res: Response): Promise<void> => {
  const code = req.query.code as string;
  const userId = req.query.state as string; // State contains the userId passed in /url

  if (!code || !userId) {
    res.status(400).send('Error: Missing code or state parameters from Google authorization.');
    return;
  }

  try {
    const email = await GmailService.handleAuthCallback(code, userId);
    
    // Redirect user to frontend dashboard
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    res.redirect(`${frontendUrl}?linked_email=${encodeURIComponent(email)}&auth_success=true`);
  } catch (error: any) {
    console.error('OAuth Callback Error:', error);
    res.status(500).send(`Authentication Failed: ${error.message || error}`);
  }
});

/**
 * GET /api/auth/status
 * Query: userId
 * Check if the user is connected to Google OAuth
 */
router.get('/status', async (req: Request, res: Response): Promise<void> => {
  const userId = req.query.userId as string;
  if (!userId) {
    res.status(400).json({ error: 'userId is required' });
    return;
  }

  try {
    const { data, error } = await supabase
      .from('gmail_credentials')
      .select('updated_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ connected: !!data, last_updated: data?.updated_at || null });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
