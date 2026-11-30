import axios from 'axios';

export function mutationErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    const response = error.response?.data as { message?: string | string[] } | undefined;
    const message = Array.isArray(response?.message) ? response.message.join(', ') : response?.message;
    return `${fallback}${error.response?.status ? ` (${error.response.status})` : ''}: ${message ?? error.message}`;
  }
  return `${fallback}: ${error instanceof Error ? error.message : 'Error inesperado'}`;
}
