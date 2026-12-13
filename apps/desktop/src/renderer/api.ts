import type { OpenForgeApi } from "../shared/api";

declare global { interface Window { openforge: OpenForgeApi } }
export const api: OpenForgeApi = window.openforge;
