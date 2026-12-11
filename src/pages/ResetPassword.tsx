import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import CampusBackdrop from '@/components/meal/CampusBackdrop';
import { KeyRound, Eye, EyeOff } from 'lucide-react';

export default function ResetPassword() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<'checking' | 'ready' | 'invalid'>('checking');
  const navigate = useNavigate();

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setStatus('ready');
      }
      // Also: if user arrives here with a valid session (recovery already processed)
      if (event === 'SIGNED_IN' && session) {
        setStatus('ready');
      }
    });

    // Check hash for recovery type
    const hash = window.location.hash;
    if (hash.includes('type=recovery')) {
      setStatus('ready');
    } else {
      // Check if user already has a session (link already processed)
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session) {
          setStatus('ready');
        } else {
          // Wait for supabase to process the URL
          timeout = setTimeout(() => {
            setStatus(prev => prev === 'checking' ? 'invalid' : prev);
          }, 5000);
        }
      });
    }

    return () => {
      subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, []);

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      toast.error('পাসওয়ার্ড মিলছে না!');
      return;
    }
    if (password.length < 6) {
      toast.error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষর হতে হবে');
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      toast.error(error.message);
    } else {
      toast.success('পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।');
      await supabase.auth.signOut();
      navigate('/auth');
    }
    setLoading(false);
  };

  if (status === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas/70 p-4">
        <CampusBackdrop />
        <div className="glass-card relative z-10 w-full max-w-md rounded-lg border border-hairline p-6 shadow-sm" role="status">
          <div className="flex flex-col items-center gap-3">
            <div className="skeleton h-8 w-8 rounded-full" />
            <div className="skeleton h-4 w-48" />
            <div className="skeleton h-4 w-32" />
            <span className="sr-only">লিংক যাচাই করা হচ্ছে...</span>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'invalid') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas/70 p-4">
        <CampusBackdrop />
        <div className="glass-card relative z-10 w-full max-w-md rounded-lg border border-hairline p-6 text-center shadow-sm">
          <p className="text-ink-secondary font-bengali">অবৈধ বা মেয়াদোত্তীর্ণ লিংক। অনুগ্রহ করে আবার পাসওয়ার্ড রিসেট করুন।</p>
          <Button className="mt-4 font-bengali" onClick={() => navigate('/auth')}>লগইনে ফিরে যান</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas/70 p-4">
      <CampusBackdrop />
      <Card className="glass-card relative z-10 w-full max-w-md rounded-lg border-hairline shadow-sm">
        <CardHeader className="text-center">
          <div className="btn-gradient mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-md">
            <KeyRound className="h-7 w-7 text-primary-foreground" />
          </div>
          <CardTitle className="text-xl font-bold font-bengali">নতুন পাসওয়ার্ড সেট করুন</CardTitle>
          <CardDescription className="font-bengali">আপনার নতুন পাসওয়ার্ড দিন</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <Label className="font-bengali">নতুন পাসওয়ার্ড</Label>
              <div className="relative mt-1">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  minLength={6}
                  className="pr-10 h-12 rounded-md bg-sunken"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <Label className="font-bengali">পাসওয়ার্ড নিশ্চিত করুন</Label>
              <div className="relative mt-1">
                <Input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  className="pr-10 h-12 rounded-md bg-sunken"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" className="w-full font-bengali h-12 rounded-md" disabled={loading}>
              {loading ? 'লোড হচ্ছে...' : 'পাসওয়ার্ড পরিবর্তন করুন'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

