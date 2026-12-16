/** Avatar siluet default seragam (latar abu-abu, siluet putih) tanpa menampilkan inisial huruf. */
export default function DefaultAvatar({ className = 'avatar-default-svg' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="100" height="100" fill="#d4d4d4" />
      <circle cx="50" cy="46" r="17" fill="#f2f2f2" />
      <circle cx="50" cy="108" r="34" fill="#f2f2f2" />
    </svg>
  );
}
