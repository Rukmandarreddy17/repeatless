import { AIService } from '../services/ai';
import dotenv from 'dotenv';
import path from 'path';

// Load env from backend root or project root
dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

async function runTests() {
  console.log('=== STARTING AI INTEGRATION TESTS ===');
  console.log('Gemini API Key Configured:', !!process.env.GEMINI_API_KEY);
  console.log('NVIDIA NIM API Key Configured:', !!process.env.NVIDIA_NIM_API_KEY);
  console.log('NVIDIA NIM Model:', process.env.NVIDIA_NIM_MODEL || 'meta/llama-3.1-8b-instruct');
  console.log('-------------------------------------');

  // 1. Test Gemini Text Generation
  console.log('\n1. Testing Gemini Text Summarization...');
  try {
    const summary = await AIService.summarizeEmail(
      'Urgent Launch Delay Q3 Launch',
      'product-team@company.com',
      'Hey Team, we ran into database migration issues on staging and have to delay the Q3 launch by 1 week. Please communicate this to marketing.'
    );
    console.log('Success! Gemini Summary Output:\n>', summary);
  } catch (err: any) {
    console.error('FAILED Gemini Summarization:', err.message || err);
  }

  // 2. Test Gemini Embeddings
  console.log('\n2. Testing Gemini Vector Embeddings...');
  try {
    const embedding = await AIService.getEmbedding('Testing vector embeddings generation');
    console.log('Success! Retrieved embedding. Vector Dimension:', embedding.length);
    if (embedding.length === 768) {
      console.log('Vector dimension is correct: 768 dimensions.');
    } else {
      console.warn('Warning: Vector dimension is', embedding.length, 'expected 768.');
    }
  } catch (err: any) {
    console.error('FAILED Gemini Embedding:', err.message || err);
  }

  // 3. Test NVIDIA NIM Classification
  console.log('\n3. Testing NVIDIA NIM Email Categorization...');
  try {
    const category = await AIService.categorizeEmail(
      'Invoice #INV-2026-904',
      'billing@aws.amazon.com',
      'Dear Customer, your invoice for the month of June 2026 is ready. Total due is $142.50. Payment will be automatically charged.'
    );
    console.log('Success! Classified Category Output:', category);
    console.log('Expected category: Finance');
  } catch (err: any) {
    console.error('FAILED NVIDIA NIM Categorization:', err.message || err);
  }

  console.log('\n=== AI INTEGRATION TESTS COMPLETE ===');
}

runTests();
