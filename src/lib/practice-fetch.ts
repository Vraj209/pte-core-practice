// A session can end while a question is open. Recheck the page on the
// server instead of continuing to show cached practice after a 401.
export async function practiceFetch(url: string, options: RequestInit) {
  const response = await fetch(url, options);
  if (response.status === 401 && typeof window !== "undefined") window.location.reload();
  return response;
}
