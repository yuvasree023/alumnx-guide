// Client for the Alumnx Jobs MCP server. The personal endpoint lives in an
// environment variable; it is never written into the repo.
function endpoint() {
  let fromConfig = '';
  try {
    if (process.env.ALUMNX_CONFIG) fromConfig = JSON.parse(process.env.ALUMNX_CONFIG).mcpUrl || '';
  } catch {
    /* ignore a malformed config and fall back */
  }
  const url = process.env.ALUMNX_MCP_URL && process.env.ALUMNX_MCP_URL.startsWith('http')
    ? process.env.ALUMNX_MCP_URL
    : fromConfig;
  if (!url) throw new Error('ALUMNX_MCP_URL is not set');
  return url;
}

let nextId = 1;

async function call(name, args = {}) {
  const res = await fetch(endpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`MCP ${res.status}: ${text.slice(0, 200)}`);
  const json = JSON.parse(text);
  if (json.error) throw new Error(`MCP error: ${json.error.message || 'unknown'}`);
  const content = json.result?.content || [];
  return content.map((c) => c.text || '').join('\n');
}

export async function searchJobsByResume(resumeText, topN = 10) {
  return parseJobs(await call('search_jobs_by_resume', { resumeText, topN }));
}

export async function matchJobs(resumeText, topN = 10) {
  return parseJobs(await call('match_jobs', { resumeText, topN }));
}

export async function searchJobsByKeyword(keyword, topN = 8) {
  return parseJobs(await call('search_jobs_by_keyword', { keyword, topN }));
}

// The server answers with a numbered list of jobs in text form. Turn that into
// structured rows so we can rank them ourselves.
export function parseJobs(text) {
  const jobs = [];
  const blocks = text.split(/\n(?=\s*\d+\.\s)/);
  for (const block of blocks) {
    const title = block.match(/\*\*(.+?)\*\*/)?.[1]?.trim();
    const apply = block.match(/Apply:\s*(\S+)/i)?.[1]?.trim();
    if (!title || !apply) continue;

    const company = block.match(/\*\*.+?\*\*\s+at\s+([^\n]+)/i)?.[1]?.trim() || '';
    const skillsRaw = block.match(/Skills:\s*([^\n]+)/i)?.[1]?.trim() || '';
    const metaLine = (block.split('\n').find((l) => /Experience:|Location:|Mode:/i.test(l)) || '')
      .split(/\|\s*Skills:/i)[0];
    const experience = metaLine.match(/Experience:\s*([^|\n]+)/i)?.[1]?.trim() || '';
    const locationRaw = metaLine.match(/Location:\s*(.+)$/i)?.[1]?.trim() || '';
    const mode = metaLine.match(/Mode:\s*([^|\n]+)/i)?.[1]?.trim() || '';

    jobs.push({
      title,
      company,
      apply,
      mode,
      location: Array.from(new Set(locationRaw.split(/\s*[|,]\s*/).filter(Boolean))).join(', '),
      experience,
      skills: skillsRaw ? skillsRaw.split(',').map((s) => s.trim()).filter(Boolean) : [],
    });
  }
  return jobs;
}

function yearsFromExperience(text) {
  if (!text) return null;
  const range = text.match(/(\d+)\s*[-–]\s*(\d+)/);
  if (range) return Number(range[1]);
  const plus = text.match(/(\d+)\s*\+/);
  if (plus) return Number(plus[1]);
  const single = text.match(/(\d+)/);
  return single ? Number(single[1]) : null;
}

const INDIA_CITIES = ['chennai', 'bengaluru', 'bangalore', 'hyderabad', 'pune', 'mumbai', 'delhi', 'noida', 'gurgaon', 'remote', 'india'];

// Our own ranking on top of the portal's matches: how many of the candidate's
// skills appear in the posting, whether the experience band fits, and whether
// the location is workable.
export function rankJobs(jobs, profile, limit = 6) {
  const skills = (profile?.skills || []).map((s) => String(s).toLowerCase()).filter(Boolean);
  const years = Number(profile?.years_experience || 0);
  const seen = new Set();
  const scored = [];

  for (const job of jobs) {
    if (seen.has(job.apply)) continue;
    seen.add(job.apply);

    const postingSkills = (job.skills || []).map((s) => String(s).toLowerCase());
    const haystack = `${job.title} ${job.company || ''} ${job.location || ''} ${postingSkills.join(' ')}`.toLowerCase();
    const skillHits = skills.filter((s) => {
      if (s.length < 2) return false;
      if (postingSkills.some((p) => p === s || p.includes(s) || s.includes(p))) return true;
      return haystack.includes(s);
    });
    const skillScore = skills.length ? (skillHits.length / Math.min(skills.length, 6)) * 60 : 30;

    const minYears = yearsFromExperience(job.experience);
    let expScore = 20;
    let expNote = 'experience not stated';
    if (minYears !== null) {
      if (minYears <= years + 1) { expScore = 25; expNote = 'within your experience'; }
      else if (minYears <= years + 3) { expScore = 10; expNote = 'slightly above your experience'; }
      else { expScore = 0; expNote = 'well above your experience'; }
    }

    const loc = `${job.location || ''}`.toLowerCase();
    const locScore = INDIA_CITIES.some((c) => loc.includes(c)) ? 15 : 5;

    const unpaid = /unpaid/i.test(`${job.title} ${job.skills ? job.skills.join(' ') : ''}`);

    scored.push({
      ...job,
      unpaid,
      score: Math.round(skillScore + expScore + locScore - (unpaid ? 15 : 0)),
      matchedSkills: skillHits.slice(0, 4),
      experienceNote: expNote,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
