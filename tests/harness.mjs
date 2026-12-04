// Tiny test harness (no dependencies).
const results = [];
export function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}
export function report(suite) {
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${suite}: ${results.length - failed}/${results.length} passed`);
  if (typeof process !== 'undefined') process.exitCode = failed ? 1 : 0;
  return { total: results.length, failed, results };
}
