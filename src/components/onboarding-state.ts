export const TOUR_FOREVER_KEY = "ou-ping:tour-dismissed-forever:v1";
export const TOUR_SESSION_KEY = "ou-ping:tour-dismissed-session:v1";

export function shouldAutoOpenTour(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (localStorage.getItem(TOUR_FOREVER_KEY) === "1") return false;
    if (sessionStorage.getItem(TOUR_SESSION_KEY) === "1") return false;
    return true;
  } catch {
    return false;
  }
}
