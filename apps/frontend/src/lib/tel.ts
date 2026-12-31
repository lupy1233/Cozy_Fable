/** legatura care suna un numar scris de om: raman cifrele si plusul, fara spatii, puncte sau paranteze */
export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`;
