// Publishes TypePlay's public iOS builder repo from this folder (codemagic.yaml + README.md) and tags a release:
//   node deploy/ios-builder/release.mjs v1
// Creates the GitHub repo (public) when it doesn't exist, commits the two files when they changed, and pushes the tag.
// A tag is never moved: every build records the tag it ran, so v1 must always mean the same yaml. The api builds on
// IOS_BUILDER_REF (apps/server/README.md "iOS export"); move it to the new tag after this.
// Repo: IOS_BUILDER_REPO's owner/name, default LukaLazaraS/typeplay-ios-builder.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tag = process.argv[2];
if (!/^v\d+$/.test(tag ?? '')) {
  console.error('usage: node deploy/ios-builder/release.mjs v<n>');
  process.exit(2);
}
const repo = (process.env.IOS_BUILDER_REPO || 'https://github.com/LukaLazaraS/typeplay-ios-builder').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
const here = import.meta.dirname;
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = (cmd, args, cwd) => {
  try {
    return run(cmd, args, cwd);
  } catch {
    return null;
  }
};

if (quiet('gh', ['repo', 'view', repo, '--json', 'name']) === null) {
  run('gh', ['repo', 'create', repo, '--public', '--description', "Builds TypePlay games for iPhone in the owner's own Codemagic account. Holds no data and no secret."]);
  console.log(`created https://github.com/${repo} (public)`);
}
const work = mkdtempSync(join(tmpdir(), 'tp-ios-builder-'));
try {
  run('git', ['init', '-q', '-b', 'main'], work);
  run('git', ['remote', 'add', 'origin', `https://github.com/${repo}.git`], work);
  const hasMain = quiet('git', ['fetch', '-q', 'origin', 'main'], work) !== null;
  if (hasMain) run('git', ['checkout', '-q', '-B', 'main', 'origin/main'], work);
  if (quiet('git', ['ls-remote', '--exit-code', '--tags', 'origin', tag], work) !== null) {
    console.error(`${tag} exists already: tags are never moved (each build records its tag). Use the next one.`);
    process.exit(1);
  }
  for (const f of ['codemagic.yaml', 'README.md']) copyFileSync(join(here, f), join(work, f));
  run('git', ['add', 'codemagic.yaml', 'README.md'], work);
  if (quiet('git', ['diff', '--cached', '--quiet'], work) === null) {
    run('git', ['commit', '-q', '-m', `Builder ${tag}`], work);
    run('git', ['push', '-q', 'origin', 'main'], work);
  }
  run('git', ['tag', tag], work);
  run('git', ['push', '-q', 'origin', tag], work);
  console.log(`https://github.com/${repo} ${tag} at ${run('git', ['rev-parse', '--short', 'HEAD'], work)}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
