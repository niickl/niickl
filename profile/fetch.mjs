import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
const token = process.env.GITHUB_TOKEN;
const cache = new URL('data/github.json', import.meta.url);

async function query(query, variables) {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const result = await response.json();
  if (result.errors?.length || !result.data) throw new Error('GraphQL returned errors');
  return result.data;
}

async function* pages(getPage) {
  let cursor = null;
  do {
    const page = await getPage(cursor);
    yield* page.edges;
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (cursor);
}

async function collect() {
  const login = config.username;
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end.getTime() - 364 * 86400000);
  const to = new Date(end.getTime() + 86399999).toISOString();
  const { user } = await query(`
    query($login:String!,$from:DateTime!,$to:DateTime!) {
      user(login:$login) {
        followers { totalCount }
        contributionsCollection(from:$from,to:$to) {
          hasAnyRestrictedContributions
          totalCommitContributions totalPullRequestContributions totalIssueContributions
          totalRepositoriesWithContributedCommits totalRepositoriesWithContributedPullRequests
          totalRepositoriesWithContributedIssues totalRepositoriesWithContributedPullRequestReviews
          commitContributionsByRepository(maxRepositories:100) { repository { isPrivate visibility } }
          pullRequestContributionsByRepository(maxRepositories:100) { repository { isPrivate visibility } }
          issueContributionsByRepository(maxRepositories:100) { repository { isPrivate visibility } }
          pullRequestReviewContributionsByRepository(maxRepositories:100) { repository { isPrivate visibility } }
          repositoryContributions(first:100) {
            pageInfo { hasNextPage }
            nodes { repository { isPrivate visibility } }
          }
          contributionCalendar {
            weeks { contributionDays { date contributionCount contributionLevel } }
          }
        }
      }
    }`, { login, from: start.toISOString(), to });
  const c = user.contributionsCollection;
  const groups = [c.commitContributionsByRepository, c.pullRequestContributionsByRepository,
    c.issueContributionsByRepository, c.pullRequestReviewContributionsByRepository];
  const counts = [c.totalRepositoriesWithContributedCommits, c.totalRepositoriesWithContributedPullRequests,
    c.totalRepositoriesWithContributedIssues, c.totalRepositoriesWithContributedPullRequestReviews];
  const publicOnly = !c.hasAnyRestrictedContributions && !c.repositoryContributions.pageInfo.hasNextPage &&
    groups.every((group, i) => group.length === counts[i]) &&
    [...groups.flat(), ...c.repositoryContributions.nodes].every(({ repository }) =>
      repository.visibility === 'PUBLIC' && !repository.isPrivate);
  const from = start.toISOString().slice(0, 10);
  const through = end.toISOString().slice(0, 10);
  const days = publicOnly ? c.contributionCalendar.weeks.flatMap(week => week.contributionDays)
    .filter(day => day.date >= from && day.date <= through) : null;
  let repositories = 0;
  let stars = 0;
  const languages = new Map();
  function add({ size, node: { name, color } }) {
    const entry = languages.get(name) ?? { name, color, bytes: 0 };
    entry.bytes += size;
    languages.set(name, entry);
  }
  for await (const { node: repo } of pages(async cursor => (await query(`
    query($login:String!,$cursor:String) {
      user(login:$login) {
        repositories(first:50,after:$cursor,ownerAffiliations:[OWNER],privacy:PUBLIC) {
          pageInfo { hasNextPage endCursor }
          edges { node {
            id stargazerCount
            languages(first:30) { pageInfo { hasNextPage endCursor } edges { size node { name color } } }
          } }
        }
      }
    }`, {login, cursor})).user.repositories)) {
    repositories++;
    stars += repo.stargazerCount;
    repo.languages?.edges.forEach(add);
    if (!repo.languages?.pageInfo.hasNextPage) continue;
    let cursor = repo.languages.pageInfo.endCursor;
    do {
      const { node } = await query(`
        query($id:ID!,$cursor:String) {
          node(id:$id) { ... on Repository {
            languages(first:100,after:$cursor) {
              pageInfo { hasNextPage endCursor } edges { size node { name color } }
            }
          } }
        }`, {id:repo.id,cursor});
      node.languages.edges.forEach(add);
      cursor = node.languages.pageInfo.hasNextPage ? node.languages.pageInfo.endCursor : null;
    } while (cursor);
  }
  return { username: login, source: 'github-public', from, through, days,
    streaks: days && getStreaks(days, through),
    total: days?.reduce((sum, day) => sum + day.contributionCount, 0) ?? null,
    metrics: { commits: publicOnly ? c.totalCommitContributions : null,
      pulls: publicOnly ? c.totalPullRequestContributions : null,
      issues: publicOnly ? c.totalIssueContributions : null, stars, repositories,
      followers: user.followers.totalCount },
    languages: [...languages.values()].sort((a,b) => b.bytes - a.bytes || a.name.localeCompare(b.name)) };
}

export function getStreaks(days, through) {
  let run = 0, longest = 0, longestEnd = null, current = 0, previous = -Infinity;
  const end = Date.parse(through);
  for (const day of [...days].sort((a,b) => a.date.localeCompare(b.date))) {
    const time = Date.parse(day.date);
    if (time - previous !== 86400000) run = 0;
    run = day.contributionCount > 0 ? run + 1 : 0;
    if (run > longest) {
      longest = run;
      longestEnd = day.date;
    }
    if (run && (time === end || time === end - 86400000)) current = run;
    previous = time;
  }
  return { current, longest, longestEnd };
}

if (!token) {
  console.log('GITHUB_TOKEN is unset. Keeping the existing cache, if present.');
} else {
  try {
    const snapshot = await collect();
    await mkdir(new URL('data/', import.meta.url), { recursive: true });
    const temporary = new URL('data/github-' + process.pid + '.tmp', import.meta.url);
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n');
    await rename(temporary, cache);
    console.log('Public GitHub snapshot updated.');
  } catch {
    console.error('GitHub refresh failed. Existing cache was preserved.');
    process.exitCode = 1;
  }
}
