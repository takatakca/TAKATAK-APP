// Langue côté serveur : témoin takatak_lang (posé par le sélecteur), sinon Accept-Language.
import { cookies, headers } from 'next/headers';
import { isLang, langFromAccept, LANG_COOKIE, type Lang } from '@/lib/i18n';

export async function getLang(): Promise<Lang> {
  const saved = (await cookies()).get(LANG_COOKIE)?.value;
  if (isLang(saved)) return saved;
  return langFromAccept((await headers()).get('accept-language'));
}
