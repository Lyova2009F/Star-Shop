interface StarMarkProps {
  className?: string;
}

export function StarMark({ className = 'w-5 h-5' }: StarMarkProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M12 2.2l2.92 5.92 6.53.95-4.73 4.6 1.12 6.51L12 17.1l-5.84 3.08 1.12-6.51-4.73-4.6 6.53-.95L12 2.2z"
        fill="currentColor"
      />
      <path
        d="M12 2.2v14.9l-5.84 3.08 1.12-6.51-4.73-4.6 6.53-.95L12 2.2z"
        fill="white"
        fillOpacity="0.22"
      />
    </svg>
  );
}
