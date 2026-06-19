import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.join(__dirname, '../../.env') });
dotenv.config({ path: path.join(__dirname, '../.env') });
dotenv.config();

import express, { Request, Response } from 'express';
import cors from 'cors';

import authRouter from './routes/auth';
import syncRouter from './routes/sync';
import threadsRouter from './routes/threads';
import chatRouter from './routes/chat';
import emailsRouter from './routes/emails';

const app = express();
const PORT = process.env.PORT || 5000;

// Enable CORS for our Vite frontend
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true
}));

// Middlewares
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health Check
app.get('/api/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRouter);
app.use('/api/sync', syncRouter);
app.use('/api/threads', threadsRouter);
app.use('/api/chat', chatRouter);
app.use('/api/emails', emailsRouter);

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: express.NextFunction) => {
  console.error('Unhandled Server Error:', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: err.message || 'An unexpected error occurred.'
  });
});

// Start Server
app.listen(PORT, () => {
  console.log(`Gmail Intelligence Platform Server running on port ${PORT}`);
});
