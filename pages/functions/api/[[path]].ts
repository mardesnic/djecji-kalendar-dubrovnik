// Every /api/* request goes to the Worker through a service binding (no public hop, no CORS).
interface Env {
  API: { fetch: (req: Request) => Promise<Response> };
}

export const onRequest = ({ request, env }: { request: Request; env: Env }) => env.API.fetch(request);
