// Small helpers shared by the security screens.

// the backend answers {msg} / {message} / plain text depending on who threw
export const errorText = async (res: Response, fallback: string) => {
  try {
    const text = await res.clone().text();
    try {
      const json = JSON.parse(text);
      const m = json?.msg || json?.message;
      return Array.isArray(m) ? m.join(', ') : m || fallback;
    } catch {
      return text || fallback;
    }
  } catch {
    return fallback;
  }
};

export const passkeysSupported = () =>
  typeof window !== 'undefined' &&
  typeof window.PublicKeyCredential !== 'undefined';

export const downloadTextFile = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};
