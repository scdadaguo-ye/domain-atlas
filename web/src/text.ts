// 语言由服务端写在 <html lang> 上（serve --lang）
export const t = (zh: string, en: string) => document.documentElement.lang.startsWith("zh") ? zh : en
