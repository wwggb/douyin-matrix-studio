import { useEffect, useState } from 'react';
import { animate } from 'motion/react';

interface NumberTickerProps {
  value: number;
  formatter?: (val: number) => string;
  className?: string;
}

export function NumberTicker({ value, formatter, className }: NumberTickerProps) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const controls = animate(display, value, {
      duration: 0.65,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <span className={className}>
      {formatter ? formatter(display) : display.toLocaleString('zh-CN')}
    </span>
  );
}
