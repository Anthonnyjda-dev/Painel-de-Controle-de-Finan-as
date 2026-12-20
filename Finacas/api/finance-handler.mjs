import { createFinanceApi } from '../server/api.mjs';

const financeApi = createFinanceApi({ ...process.env, COOKIE_SECURE: 'true' });

export default function handler(request, response) {
  const url = new URL(request.url, 'https://localhost');
  const route = url.searchParams.get('financeRoute');
  if (!route || !/^[a-z]+$/.test(route)) {
    response.statusCode = 404;
    return response.end();
  }
  url.searchParams.delete('financeRoute');
  request.url = `/api/finance/${route}${url.search}`;
  return financeApi(request, response, () => {
    response.statusCode = 404;
    response.end();
  });
}
