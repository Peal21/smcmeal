import { useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="text-center animate-fade-up">
        <p className="font-data text-8xl font-bold tabular text-ink">404</p>
        <p className="mb-2 mt-4 text-xl font-semibold font-bengali text-ink">
          পেজ খুঁজে পাওয়া যায়নি!
        </p>
        <p className="mb-6 text-sm text-ink-muted font-bengali">
          আপনি যে পেজটি খুঁজছেন সেটি নেই বা সরিয়ে নেওয়া হয়েছে।
        </p>
        <a
          href="/"
          className="press inline-flex h-12 items-center gap-2 rounded-md bg-brand-700 px-6 font-bengali font-semibold text-primary-foreground shadow-sm hover:bg-brand-800"
        >
          হোমে ফিরে যান
        </a>
      </div>
    </div>
  );
};

export default NotFound;
