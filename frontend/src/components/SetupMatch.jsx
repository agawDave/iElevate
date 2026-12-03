// How well a specialist's preferred setup matches a beneficiary's, as a
// percentage, and how it was computed: learning mode 30, schedule 50, distance
// 20 (only when face to face is possible; otherwise out of 80). Mirrors
// evaluateMatch in backend/src/lib/elevatePreferredSetup.js.
export default function SetupMatch({ setup }) {
  if (!setup?.items?.length) return null;
  const possible = setup.items.reduce((sum, item) => sum + item.max, 0);
  return (
    <details className="mt-1 text-xs text-slate-600">
      <summary className="cursor-pointer font-medium text-brand-600 hover:underline">Setup match {setup.percent}%</summary>
      <table className="mt-1.5 w-full">
        <thead className="text-left text-slate-400">
          <tr>
            <th className="py-0.5 pr-3 font-normal">Criterion</th>
            <th className="py-0.5 pr-3 font-normal">Match</th>
            <th className="py-0.5 text-right font-normal">Points</th>
          </tr>
        </thead>
        <tbody>
          {setup.items.map((item) => (
            <tr key={item.key} className="align-top">
              <td className="whitespace-nowrap py-0.5 pr-3">{item.label}</td>
              <td className="py-0.5 pr-3">{item.detail}</td>
              <td className="whitespace-nowrap py-0.5 text-right">{item.points} / {item.max}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1.5 font-medium text-slate-700">
        ({setup.items.map((item) => item.points).join(' + ')}) ÷ {possible} = {setup.percent}%
      </p>
      <p className="text-slate-400">
        Schedule = 50 × shared free times ÷ the beneficiary&apos;s free times.
        {possible < 100 ? ' No face-to-face sessions together, so distance doesn’t count and the match is out of 80.' : ' Distance: same barangay 20, same city 10.'}
      </p>
    </details>
  );
}
