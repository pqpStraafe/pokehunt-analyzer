import React from "react";

interface Props {
  type: string;
  color: string;
  className?: string;
}

export const TypeWatermark: React.FC<Props> = ({ type, color, className = "" }) => {
  switch (type) {
    case "water":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M50 8 C50 8 18 46 18 66 C18 83.7 32.3 96 50 96 C67.7 96 82 83.7 82 66 C82 46 50 8 50 8 Z" />
        </svg>
      );
    case "fire":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M54 8 C56 26 42 35 42 48 C42 54 46 58 51 58 C57 58 61 52 60 44 C73 53 80 65 78 78 C75 90 64 96 50 96 C33 96 20 84 20 67 C20 47 36 33 44 21 C47 16 51 12 54 8 Z" />
        </svg>
      );
    case "grass":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M84 14 C46 14 18 36 16 74 C16 80 18 85 21 88 C32 70 49 52 70 38 C53 55 37 72 28 88 C34 90 42 90 50 88 C74 80 86 52 84 14 Z" />
        </svg>
      );
    case "electric":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M58 6 L18 56 L47 56 L39 94 L82 42 L53 42 Z" />
        </svg>
      );
    case "psychic":
      return (
        <svg viewBox="0 0 100 100" fill="none" stroke={color} strokeWidth="9" className={className} aria-hidden="true">
          <circle cx="50" cy="50" r="34" />
          <circle cx="50" cy="50" r="14" fill={color} stroke="none" />
        </svg>
      );
    case "ghost":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M50 12 C28 12 18 28 18 52 L18 88 L32 78 L44 88 L56 78 L68 88 L82 78 L82 52 C82 28 72 12 50 12 Z" />
        </svg>
      );
    case "ice":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <polygon points="50,6 70,26 94,30 78,50 94,70 70,74 50,94 30,74 6,70 22,50 6,30 30,26" />
        </svg>
      );
    case "dragon":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M50 10 L86 42 L68 90 L32 90 L14 42 Z" />
        </svg>
      );
    case "fighting":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M22 44 C22 30 30 24 38 24 C42 24 44 26 46 29 C48 24 54 22 60 24 C66 25 70 29 72 34 C77 35 80 40 80 48 L80 68 C80 82 68 90 50 90 C32 90 22 80 22 66 Z" />
        </svg>
      );
    case "poison":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <circle cx="50" cy="44" r="28" />
          <circle cx="28" cy="76" r="11" />
          <circle cx="68" cy="80" r="9" />
        </svg>
      );
    case "ground":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <polygon points="8,82 36,28 56,60 72,38 92,82" />
        </svg>
      );
    case "rock":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <polygon points="28,16 70,12 90,46 76,86 24,88 10,50" />
        </svg>
      );
    case "flying":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M12 68 C22 34 52 16 88 18 C72 34 62 46 58 60 C72 52 80 50 88 52 C68 68 44 76 12 68 Z" />
        </svg>
      );
    case "bug":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <ellipse cx="50" cy="56" rx="24" ry="30" />
          <circle cx="50" cy="22" r="12" />
        </svg>
      );
    case "steel":
      return (
        <svg viewBox="0 0 100 100" fill="none" stroke={color} strokeWidth="14" className={className} aria-hidden="true">
          <polygon points="50,12 84,31 84,69 50,88 16,69 16,31" />
        </svg>
      );
    case "dark":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <path d="M66 14 C40 16 20 36 22 62 C24 82 44 94 68 88 C50 82 42 66 44 48 C46 32 54 20 66 14 Z" />
        </svg>
      );
    case "fairy":
      return (
        <svg viewBox="0 0 100 100" fill={color} className={className} aria-hidden="true">
          <polygon points="50,8 61,38 92,50 61,62 50,92 39,62 8,50 39,38" />
        </svg>
      );
    case "normal":
    default:
      return (
        <svg viewBox="0 0 100 100" fill="none" stroke={color} strokeWidth="16" className={className} aria-hidden="true">
          <circle cx="50" cy="50" r="32" />
        </svg>
      );
  }
};
