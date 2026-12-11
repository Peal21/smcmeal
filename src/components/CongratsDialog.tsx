import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { CONGRATS_EVENT } from '@/lib/notify';
import { CheckCircle2 } from 'lucide-react';

export default function CongratsDialog() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail || 'সফল হয়েছে';
      setMessage(detail);
      setOpen(true);
      window.setTimeout(() => setOpen(false), 2200);
    };
    window.addEventListener(CONGRATS_EVENT, handler);
    return () => window.removeEventListener(CONGRATS_EVENT, handler);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm rounded-xl border-hairline bg-surface shadow-sm">
        <DialogTitle className="sr-only">অভিনন্দন</DialogTitle>
        <DialogDescription className="sr-only">{message}</DialogDescription>
        <div className="flex flex-col items-center text-center py-4 px-2 gap-3">
          <div className="h-20 w-20 rounded-full bg-brand-700 flex items-center justify-center shadow-sm">
            <CheckCircle2 className="h-11 w-11 text-primary-foreground" strokeWidth={2.5} />
          </div>
          <h2 className="text-3xl font-extrabold font-bengali text-brand-700">
            অভিনন্দন!
          </h2>
          <p className="text-sm font-bengali text-foreground/80 leading-relaxed">
            {message}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
