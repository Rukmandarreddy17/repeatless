import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import path from 'path';

// Load env from backend root or project root
dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

const geminiApiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({ apiKey: geminiApiKey });

async function listModels() {
  console.log('Gemini API Key:', geminiApiKey ? 'Present' : 'Missing');
  try {
    const response = await ai.models.list();
    console.log('\nRaw Response Keys:', Object.keys(response || {}));
    console.log('Raw Response:', JSON.stringify(response, null, 2));
  } catch (err: any) {
    console.error('Error listing models:', err.message || err);
  }
}

listModels();
