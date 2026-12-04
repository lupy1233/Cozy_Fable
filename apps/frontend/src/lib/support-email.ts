// Adresa de suport publica (coapta la build). Trebuie sa fie aceeasi cu SUPPORT_EMAIL din
// backend; gol = nicio linie de contact (security.txt foloseste SECURITY_EMAIL, cu fallback aici).
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || '';
