// v1/prefs/display (API_SPEC.md §2.19): the lesson reading aids, scoped to the
// active course server-side. PUT changes only the fields it sends.
import { apiFetch } from "./httpClient";
import type { DisplayPrefsResponse, UpdateDisplayPrefsRequest } from "../types/api";

export function getDisplayPrefs(): Promise<DisplayPrefsResponse> {
  return apiFetch<DisplayPrefsResponse>("/v1/prefs/display");
}

export function updateDisplayPrefs(request: UpdateDisplayPrefsRequest): Promise<DisplayPrefsResponse> {
  return apiFetch<DisplayPrefsResponse>("/v1/prefs/display", { method: "PUT", body: request });
}
