// Chat extras (Team mode step 8): your one chat privacy switch, "Show when I’ve read messages" (in Settings).
// Off: the people you chat with don't see a blue ✓✓ when you've read their messages, and you don't see theirs either
// (like WhatsApp). The database keeps it (chat_settings in supabase/schema.sql) and checks it each time it works out
// "seen", so the app only shows the switch.
import { EXTRAS_MISSING } from '../utils/chat';
import { supabase } from './supabase';
import { fail } from './teams';

type Client = NonNullable<typeof supabase>;

/** The database hasn't got the chat extras yet (schema.sql not run again since step 8). */
export class ChatExtrasMissingError extends Error {
  constructor() {
    super(EXTRAS_MISSING);
    this.name = 'ChatExtrasMissingError';
  }
}

function failPrivacy(error: { message: string; code?: string }, client: Client): never {
  if (error.code === 'PGRST202' || error.code === '42883') throw new ChatExtrasMissingError();
  return fail(error, client);
}

function cloudChatPrivacy(client: Client) {
  return {
    /** Whether the people you chat with see when you've read their messages (on, unless you switched it off). */
    async showsSeen(): Promise<boolean> {
      const { data, error } = await client.rpc('chat_privacy');
      if (error) failPrivacy(error, client);
      return data !== false;
    },

    /** Saves the switch. Resolves to what was saved. */
    async setShowsSeen(on: boolean): Promise<boolean> {
      const { data, error } = await client.rpc('set_chat_privacy', { show_seen: on });
      if (error) failPrivacy(error, client);
      return data !== false;
    },
  };
}

export type ChatPrivacyService = ReturnType<typeof cloudChatPrivacy>;

/** Chats need cloud accounts, so with no Supabase keys this is null (and Settings has no Privacy card). */
export const chatPrivacyService: ChatPrivacyService | null = supabase ? cloudChatPrivacy(supabase) : null;
