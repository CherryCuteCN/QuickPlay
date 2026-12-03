'use strict'

module.exports = async function reportPullRequest({ github, context }) {
  const { lstat, readFile } = require('node:fs/promises')
  const { join } = require('node:path')
  const { stripVTControlCharacters } = require('node:util')
  const run = context.payload.workflow_run
  const repo = context.repo
  const marker = '<!-- quickplay-pr-checks -->'
  const failed = run.conclusion !== 'success'

  const { data: currentRun } = await github.rest.actions.getWorkflowRun({
    ...repo, run_id: run.id,
  })
  if (currentRun.status !== 'completed' || currentRun.run_attempt !== run.run_attempt)
    return

  const linked = new Set((run.pull_requests ?? []).map(pr => pr.number))
  const prs = await github.paginate(github.rest.pulls.list, {
    ...repo, state: 'open', head: `${run.head_repository.owner.login}:${run.head_branch}`,
  })
  const matching = prs.filter(pr =>
    pr.head.repo?.id === run.head_repository.id &&
    pr.head.sha === run.head_sha &&
    (linked.size === 0 || linked.has(pr.number)))
  if (matching.length === 0)
    return

  const body = [
    marker,
    `<!-- run: ${run.run_number}/${run.run_attempt} -->`,
    failed ? '**QuickPlay checks failed.**' : '**QuickPlay lint and tests passed.**',
  ]

  if (failed) {
    const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRunAttempt, {
      ...repo, run_id: run.id, attempt_number: run.run_attempt,
    })
    const checks = jobs.find(job => job.name === 'Lint and test')
    const logs = { 'Install dependencies': 'install', Lint: 'lint', Test: 'test' }
    const failures = (checks?.steps ?? []).filter(step =>
      ['failure', 'timed_out'].includes(step.conclusion))

    for (const step of failures) {
      body.push('', `- **${Object.hasOwn(logs, step.name) ? step.name : 'CI setup'}**`)
      if (!Object.hasOwn(logs, step.name))
        continue

      // PR logs are untrusted text. Keep excerpts inside indented code blocks.
      const path = join(process.env.RUNNER_TEMP, 'pr-diagnostics', `${logs[step.name]}.log`)
      const file = await lstat(path).catch(() => null)
      if (!file?.isFile() || file.size > 16384)
        continue
      const lines = stripVTControlCharacters(await readFile(path, 'utf8'))
        .replace(/\r\n?/g, '\n')
        // eslint-disable-next-line no-control-regex -- Strip control characters from untrusted log excerpts.
        .replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
        .split('\n')
        .filter(line => line.trim())
      const errors = lines.filter(line => /(?:\bFAIL\b|\berror\b|AssertionError|ERR_PNPM|╭─\[)/i.test(line))
      const excerpt = (errors.length ? errors.slice(0, 8) : lines.slice(-8))
        .map(line => `      ${line.trim().slice(0, 240)}`)
      if (excerpt.length)
        body.push('', ...excerpt)
    }
    if (failures.length === 0)
      body.push('', 'The check job did not complete. See the run for details.')
  }

  body.push('', `[View CI run for ${run.head_sha.slice(0, 7)}](${run.html_url})`)
  for (const pr of matching) {
    const comments = await github.paginate(github.rest.issues.listComments, {
      ...repo, issue_number: pr.number,
    })
    const existing = comments.find(comment =>
      comment.user?.login === 'github-actions[bot]' && comment.body?.startsWith(marker))
    const [, number, attempt] = existing?.body?.match(/<!-- run: (\d+)\/(\d+) -->/) ?? []
    if (Number(number) > run.run_number ||
        (Number(number) === run.run_number && Number(attempt) > run.run_attempt))
      continue

    const { data: current } = await github.rest.pulls.get({ ...repo, pull_number: pr.number })
    if (current.state !== 'open' || current.head.sha !== run.head_sha)
      continue

    if (existing) {
      await github.rest.issues.updateComment({
        ...repo, comment_id: existing.id, body: body.join('\n'),
      })
    } else if (failed) {
      await github.rest.issues.createComment({
        ...repo, issue_number: pr.number, body: body.join('\n'),
      })
    }
  }
}
