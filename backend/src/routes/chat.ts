import { Router, Request, Response } from 'express';
import { ChatService } from '../services/chat';

const router = Router();

/**
 * POST /api/chat/query
 * Body: { userId, query, history: [ { role, content } ] }
 * Runs RAG search and returns synthesized answer with sources
 */
router.post('/query', async (req: Request, res: Response): Promise<void> => {
  const { userId, query, history } = req.body;

  if (!userId || !query) {
    res.status(400).json({ error: 'userId and query are required' });
    return;
  }

  const chatHistory = history || [];

  try {
    const response = await ChatService.answerQuery(userId, query, chatHistory);
    res.json(response);
  } catch (error: any) {
    console.error('Chat routing error:', error);
    res.status(500).json({ error: error.message || 'Error processing chat query.' });
  }
});

export default router;
