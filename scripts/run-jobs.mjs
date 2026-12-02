/**
 * The one way a script lists the jobs of a workflow run. GitHub answers a page of 100 jobs of a merge group's run
 * (about 150 jobs) with a 502, so jobs come in pages of this size, and a reader follows the pages until it has them all.
 * `scripts/run-jobs.test.mjs` fails a script that reads the jobs endpoint any other way.
 */
export const JOBS_PER_PAGE = 30;

/**
 * The URL of one page of a run's jobs.
 * @param {string} run the run's path, such as `repos/o/r/actions/runs/7` or `…/runs/7/attempts/2`
 * @param {number} page
 * @param {string} [query] extra query parameters, ending in `&`, such as `filter=latest&`
 */
export function jobsPage(run, page, query = "") {
  return `${run}/jobs?${query}per_page=${JOBS_PER_PAGE}&page=${page}`;
}

/**
 * Every job of a run, read with `get(url)` (which returns the parsed `{ total_count, jobs }`) one page at a time.
 * @param {(url: string) => any} get
 * @param {string} run
 * @param {string} [query]
 */
export function listJobs(get, run, query = "") {
  const jobs = [];
  for (let page = 1; ; page += 1) {
    const body = get(jobsPage(run, page, query));
    jobs.push(...(body.jobs ?? []));
    if (jobs.length >= body.total_count || (body.jobs ?? []).length < JOBS_PER_PAGE) return jobs;
  }
}

/** The page sizes a slice of jobs is read in, from the whole page down: each divides the one before, so a smaller page lines up with the jobs of the larger one. */
export const SLICE_SIZES = [JOBS_PER_PAGE, 10, 5, 1];

/**
 * The jobs from `offset` for `size`, read as one page. GitHub can answer one page with a 502 on every try while its
 * neighbours answer at once, so a page that will not answer is read again as its smaller slices; only a single job
 * that will not answer throws.
 */
async function readSlice(get, run, query, offset, sizes) {
  const [size, ...smaller] = sizes;
  try {
    return await get(`${run}/jobs?${query}per_page=${size}&page=${offset / size + 1}`);
  } catch (error) {
    if (smaller.length === 0) throw error;
    const jobs = [];
    let total_count = 0;
    for (let at = offset; at < offset + size; at += smaller[0]) {
      const body = await readSlice(get, run, query, at, smaller);
      jobs.push(...(body.jobs ?? []));
      total_count = body.total_count;
      if ((body.jobs ?? []).length < smaller[0] || at + smaller[0] >= total_count) break;
    }
    return { jobs, total_count };
  }
}

/** As `listJobs`, for a `get` that returns a promise; a page GitHub will not answer is read in smaller slices. */
export async function listJobsAsync(get, run, query = "") {
  const jobs = [];
  for (let page = 1; ; page += 1) {
    const body = await readSlice(get, run, query, (page - 1) * JOBS_PER_PAGE, SLICE_SIZES);
    jobs.push(...(body.jobs ?? []));
    if (jobs.length >= body.total_count || (body.jobs ?? []).length < JOBS_PER_PAGE) return jobs;
  }
}
