import type { ChatMessage, LlmProvider, Session } from '../types';
import { assistantSystemPrompt } from './prompts';
import { chatComplete } from './llm';

export async function askAssistant(
  provider: LlmProvider,
  history: ChatMessage[],
  question: string,
  session: Session | null,
): Promise<string> {
  const transcript = session?.refinedText ?? session?.rows.map((r) => r.text).join('\n') ?? null;
  const system = assistantSystemPrompt(session?.courseName ?? null, transcript);
  const messages = [
    { role: 'system' as const, content: system },
    ...history.slice(-12).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user' as const, content: question },
  ];
  const answer = await chatComplete(provider, messages, { temperature: 0.4, maxTokens: 1600 });
  return answer.trim();
}
