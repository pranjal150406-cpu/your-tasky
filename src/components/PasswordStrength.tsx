const STRENGTH_LABELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];

/** 0–4: one point each for length, mixed case, a number and a symbol. */
function passwordScore(pw: string): number {
  const score = [pw.length >= 8, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;
  return pw.length < 8 ? Math.min(score, 1) : score;
}

/** Four coloured bars + a label; slides open once the user starts typing. */
export default function PasswordStrength({ password, show = true }: { password: string; show?: boolean }) {
  const score = passwordScore(password);
  return (
    <div className={`collapsible ${show && password ? 'open' : ''}`} aria-live="polite">
      <div>
        <div className={`strength score-${score}`}>
          <div className="strength-bars">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={i <= score ? 'on' : ''} />
            ))}
          </div>
          <span className="strength-label">{STRENGTH_LABELS[score]}</span>
        </div>
      </div>
    </div>
  );
}
