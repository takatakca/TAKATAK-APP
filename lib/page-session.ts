// Session lue par une page serveur : jamais d'erreur si la base n'est pas configurée.
import { dbConfigured } from '@/lib/db';
import { getSession, type Session } from '@/lib/session';

export async function pageSession(): Promise<Session | null> {
  if (!dbConfigured()) return null;
  try {
    return await getSession();
  } catch {
    return null;
  }
}
