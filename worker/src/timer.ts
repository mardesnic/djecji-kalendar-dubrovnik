// Starts the GitHub Actions jobs on time. GitHub's own schedule runs hours late, but a run
// started through the API begins at once. The jobs themselves still run on GitHub.
const API = 'https://api.github.com/repos/mardesnic/djecji-kalendar-dubrovnik/actions/workflows';

// Keys must match [triggers] crons in wrangler.toml (UTC, so in summer everything is an hour later in Zagreb).
export const JOBS: Record<string, { workflow: string; inputs?: Record<string, string> }> = {
  '40 5 * * *': { workflow: 'scrape.yml' }, // 06:40 / 07:40 Zagreb
  // 08:10 and 18:10 / 09:10 and 19:10 Zagreb: inside the sending windows in notify.ts all year.
  // Without "auto" GitHub would use the form default (morning) in the evening too.
  '10 7,17 * * *': { workflow: 'notify.yml', inputs: { slot: 'auto' } },
};

export async function startJob(cron: string, token: string | undefined): Promise<void> {
  const job = JOBS[cron];
  if (!job) throw new Error(`Nepoznat raspored: ${cron}`);
  if (!token) throw new Error('GITHUB_TOKEN nije postavljen');
  const res = await fetch(`${API}/${job.workflow}/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'djecji-kalendar-dubrovnik', // GitHub rejects requests without one
    },
    body: JSON.stringify({ ref: 'main', ...(job.inputs && { inputs: job.inputs }) }),
    signal: AbortSignal.timeout(10_000),
  });
  // 401: wrong or revoked token. 403/404: the token lacks Actions: write on this repository.
  if (!res.ok) throw new Error(`GitHub je vratio HTTP ${res.status} za ${job.workflow}`);
  console.log(`Pokrenuto: ${job.workflow}`);
}
