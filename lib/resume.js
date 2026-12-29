import mammoth from 'mammoth';
import { generateJSON } from './gemini.js';

const PROFILE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING' },
    headline: { type: 'STRING' },
    years_experience: { type: 'NUMBER' },
    skills: { type: 'ARRAY', items: { type: 'STRING' } },
    roles: { type: 'ARRAY', items: { type: 'STRING' } },
    education: { type: 'STRING' },
    summary: { type: 'STRING' },
  },
  required: ['skills', 'years_experience'],
};

const SYSTEM = `You read resumes and return a structured profile.
Only use what the resume says. If years of experience are not stated, count them from the
roles and dates and round down. List 8 to 15 concrete skills, in the words the resume uses.`;

export async function extractProfile({ buffer, mimeType, filename }) {
  const name = (filename || '').toLowerCase();

  if (name.endsWith('.docx') || mimeType?.includes('wordprocessingml')) {
    const { value } = await mammoth.extractRawText({ buffer });
    const text = (value || '').trim();
    if (text.length < 30) throw new Error('That document had no readable text.');
    const out = await generateJSON({
      system: SYSTEM,
      prompt: `Resume text:\n\n${text.slice(0, 20000)}\n\nReturn the structured profile.`,
      schema: PROFILE_SCHEMA,
    });
    return { profile: out.data, usage: out.usage, model: out.model, text };
  }

  if (name.endsWith('.pdf') || mimeType === 'application/pdf') {
    // Gemini reads PDFs directly, so there is no separate parser to keep in sync.
    const out = await generateJSON({
      system: SYSTEM,
      prompt: 'This attachment is a resume PDF. Return the structured profile.',
      schema: PROFILE_SCHEMA,
      extraParts: [{ inlineData: { mimeType: 'application/pdf', data: buffer.toString('base64') } }],
    });
    return { profile: out.data, usage: out.usage, model: out.model, text: '' };
  }

  if (name.endsWith('.txt') || mimeType?.startsWith('text/')) {
    const text = buffer.toString('utf8');
    const out = await generateJSON({
      system: SYSTEM,
      prompt: `Resume text:\n\n${text.slice(0, 20000)}\n\nReturn the structured profile.`,
      schema: PROFILE_SCHEMA,
    });
    return { profile: out.data, usage: out.usage, model: out.model, text };
  }

  throw new Error('Please upload the resume as PDF, DOCX or TXT.');
}
