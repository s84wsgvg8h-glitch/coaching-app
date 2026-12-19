type LimitlessLogoProps = {
  className?: string;
};

export default function LimitlessLogo({ className = "" }: LimitlessLogoProps) {
  return (
    <span className={`limitless-logo ${className}`.trim()}>
      <img
        src="/brand/limitless-logo.png"
        alt="Limitless"
        className="limitless-logo__img limitless-logo__img--on-dark"
        draggable={false}
      />
      <img
        src="/brand/limitless-logo-ink.png"
        alt="Limitless"
        className="limitless-logo__img limitless-logo__img--on-light"
        draggable={false}
      />
    </span>
  );
}
