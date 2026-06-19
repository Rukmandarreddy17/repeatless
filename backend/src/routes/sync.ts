import { Router, Request, Response } from 'express';
import { GmailService } from '../services/gmail';

const router = Router();

/**
 * POST /api/sync/trigger
 * Body: { userId, maxEmails }
 * Starts the Gmail syncing task
 */
router.post('/trigger', async (req: Request, res: Response): Promise<void> => {
  const { userId, maxEmails } = req.body;

  if (!userId) {
    res.status(400).json({ error: 'userId is required' });
    return;
  }

  const limit = maxEmails ? parseInt(maxEmails, 10) : 100;

  try {
    const result = await GmailService.syncInbox(userId, limit);
    res.json({
      success: true,
      message: 'Sync completed successfully.',
      synced: result.synced,
      skipped: result.skipped
    });
  } catch (error: any) {
    console.error(`Sync error for user ${userId}:`, error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal Server Error during sync'
    });
  }
});

export default router;
