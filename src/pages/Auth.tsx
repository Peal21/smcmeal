import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { UtensilsCrossed, ShieldCheck, Download, LogIn, UserPlus, Lock, Mail, User, GraduationCap, ArrowLeft, Sparkles, Zap, Star, KeyRound, Sun, Moon, Check, Eye, EyeOff, Copy } from 'lucide-react';
import { useTheme } from 'next-themes';
import { generateMealExcel } from '@/lib/excelGenerator';
import { isDefaultFeastDay } from '@/lib/feastDay';
import { playClickSound, playSuccessSound } from '@/lib/sounds';
import CampusBackdrop from '@/components/meal/CampusBackdrop';

export default function Auth() {
  const [loading, setLoading] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [year, setYear] = useState('1st');
  const [gender, setGender] = useState('male');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPortalPassword, setAdminPortalPassword] = useState('');
  const [masterLoginId, setMasterLoginId] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [showForgot, setShowForgot] = useState(false);
  const [forgotStep, setForgotStep] = useState<'email' | 'otp' | 'newpass'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [receivedOtpCode, setReceivedOtpCode] = useState('');
  const [emailSentStatus, setEmailSentStatus] = useState<boolean | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [signupEnabled, setSignupEnabled] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);

  const { enableAdminMode, disableAdminMode } = useAuth();
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    setMounted(true);
    supabase.rpc('is_signup_enabled' as any).then(({ data }) => {
      if (typeof data === 'boolean') setSignupEnabled(data);
    });
  }, []);

  // Resend countdown timer
  useEffect(() => {
    if (resendTimer <= 0) return;
    const interval = setInterval(() => setResendTimer(t => t - 1), 1000);
    return () => clearInterval(interval);
  }, [resendTimer]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    disableAdminMode();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail, password: loginPassword });
    if (error) { toast.error(error.message); setLoading(false); return; }
    toast.success('লগইন সফল!');
    playSuccessSound();
    setLoading(false);
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: signupEmail, password: signupPassword,
      options: { data: { full_name: fullName, roll_number: rollNumber || null, year, gender }, emailRedirectTo: `${window.location.origin}/` },
    });
    if (error) { toast.error(error.message); }
    else { 
      toast.success('অ্যাকাউন্ট তৈরি হয়েছে! ইমেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে।', { duration: 10000 });
      playSuccessSound();
    }
    setLoading(false);
  };

  const resetForgotState = () => {
    playClickSound();
    setShowForgot(false);
    setForgotStep('email');
    setOtpCode('');
    setReceivedOtpCode('');
    setEmailSentStatus(null);
    setNewPassword('');
    setConfirmNewPassword('');
    setForgotEmail('');
    setResendTimer(0);
  };

  const extractEdgeError = async (error: any, data?: any): Promise<string> => {
    if (data?.error) return data.error;
    if (error) {
      if (error.context && typeof error.context.json === 'function') {
        try {
          const body = await error.context.json();
          if (body?.error) return body.error;
          if (body?.message) return body.message;
        } catch {}
      }
      return error.message || 'অনুরোধ ব্যর্থ হয়েছে';
    }
    return 'সমস্যা হয়েছে, পুনরায় চেষ্টা করুন';
  };

  const handleForgotSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = forgotEmail.trim();
    if (!query) { toast.error('ইমেইল অথবা রোল নম্বর দিন'); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('password-reset-otp', {
        body: { action: 'generate', identifier: query, email: query },
      });
      if (error || data?.error) {
        throw new Error(await extractEdgeError(error, data));
      }

      if (data?.email) {
        setForgotEmail(data.email);
      }
      if (data?.code) {
        setReceivedOtpCode(data.code);
        setOtpCode(data.code);
      }
      setEmailSentStatus(!!data?.email_sent);

      if (data?.email_sent) {
        toast.success(data.message || 'আপনার ইমেইলে ওটিপি কোড পাঠানো হয়েছে।', { duration: 10000 });
      } else if (data?.code) {
        toast.success(`আপনার ওটিপি কোড: ${data.code}`, { duration: 25000 });
      } else if (data?.message) {
        toast.success(data.message);
      }

      playSuccessSound();
      setForgotStep('otp');
      setResendTimer(60);
    } catch (err: any) {
      toast.error(err.message || 'কোড পাঠাতে সমস্যা হয়েছে');
    }
    setLoading(false);
  };

  const handleResendCode = async () => {
    if (resendTimer > 0) return;
    setLoading(true);
    try {
      const query = forgotEmail.trim();
      const { data, error } = await supabase.functions.invoke('password-reset-otp', {
        body: { action: 'generate', identifier: query, email: query },
      });
      if (error || data?.error) {
        throw new Error(await extractEdgeError(error, data));
      }

      if (data?.email) {
        setForgotEmail(data.email);
      }
      if (data?.code) {
        setReceivedOtpCode(data.code);
        setOtpCode(data.code);
        toast.success(`নতুন কোড: ${data.code}`, { duration: 25000 });
      } else if (data?.message) {
        toast.success(data.message);
      }
      setEmailSentStatus(!!data?.email_sent);
      setResendTimer(60);
    } catch (err: any) {
      toast.error(err.message || 'কোড পাঠাতে সমস্যা হয়েছে');
    }
    setLoading(false);
  };

  const handleVerifyAndResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) { toast.error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষর হতে হবে'); return; }
    if (newPassword !== confirmNewPassword) { toast.error('পাসওয়ার্ড মিলছে না!'); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('password-reset-otp', {
        body: {
          action: 'verify',
          email: forgotEmail.trim(),
          code: otpCode.trim(),
          new_password: newPassword,
        },
      });
      if (error || data?.error) {
        throw new Error(await extractEdgeError(error, data));
      }
      toast.success('পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।', { duration: 8000 });
      playSuccessSound();
      setLoginEmail(forgotEmail);
      setLoginPassword(newPassword);
      resetForgotState();
    } catch (err: any) {
      toast.error(err.message || 'পাসওয়ার্ড পরিবর্তন করতে সমস্যা হয়েছে');
    }
    setLoading(false);
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    enableAdminMode();
    try {
      // 1) Master credentials (login id + password) — no portal password needed.
      if (!adminEmail.includes('@')) {
        const { data, error } = await supabase.functions.invoke('master-admin-login', {
          body: { login_id: adminEmail.trim(), password: adminPassword },
        });
        if (!error && !data?.error && data?.email && data?.token_hash) {
          const { error: vErr } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
          if (vErr) throw vErr;
          toast.success('মাস্টার অ্যাডমিন লগইন সফল!');
          playSuccessSound();
          setLoading(false);
          return;
        }
        throw new Error('ভুল মাস্টার আইডি বা পাসওয়ার্ড');
      }

      // 2) Email + password sign-in.
      const { data: signInData, error } = await supabase.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
      if (error || !signInData?.user) throw new Error(error?.message || 'লগইন ব্যর্থ');

      const { data: roles } = await supabase.from('user_roles').select('role').eq('user_id', signInData.user.id);
      const isSuper = roles?.some(r => r.role === 'super_admin');
      const isManagerRole = roles?.some(r => r.role === 'meal_manager');
      if (!isSuper && !isManagerRole) {
        await supabase.auth.signOut();
        throw new Error('এই অ্যাকাউন্টে অ্যাডমিন অনুমতি নেই!');
      }

      // 3) Super admin: no dedicated portal password required.
      if (isSuper) {
        toast.success('সুপার অ্যাডমিন লগইন সফল!');
        playSuccessSound();
        setLoading(false);
        return;
      }

      // 4) Meal manager must pass dedicated portal password.
      const { data: isValid, error: pErr } = await supabase.rpc('verify_admin_portal_password' as any, { _password: adminPortalPassword });
      if (pErr || !isValid) {
        await supabase.auth.signOut();
        throw new Error('Dedicated Admin Password ভুল।');
      }
      toast.success('অ্যাডমিন লগইন সফল!');
      playSuccessSound();
    } catch (err: any) {
      disableAdminMode();
      toast.error(err?.message || 'লগইন ব্যর্থ');
    }
    setLoading(false);
  };

  const LoadingSpinner = () => (
    <span className="flex items-center gap-2">লোড হচ্ছে...</span>
  );

  const inputCls = "pl-10 h-12 rounded-md bg-sunken border-border-strong focus-visible:ring-2 focus-visible:ring-brand-700";

  return (
    <div className="min-h-screen bg-canvas/70 font-bengali">
      {/* Living background: aurora drift + crossfading campus photos */}
      <CampusBackdrop />
      {/* Theme Switcher Toggle */}
      <div className="absolute top-4 right-4 z-50">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="h-8 w-8 rounded-md border border-hairline bg-surface/80 text-ink-secondary backdrop-blur-sm hover:bg-sunken"
          title="Theme Switcher"
        >
          <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
          <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
        </Button>
      </div>

      {/* ══════ SPLIT SCREEN: photo hero + form ══════ */}
      <div className="relative z-10 flex min-h-screen flex-col lg:flex-row">
        {/* Hero — 220px banner on mobile, full-bleed left 55% on desktop */}
        <section className="relative h-[220px] shrink-0 overflow-hidden lg:h-auto lg:min-h-screen lg:w-[55%]">
          <img src="/smc_1.jpg" alt="সাতক্ষীরা মেডিকেল কলেজ" className="hero-kenburns absolute inset-0 h-full w-full object-cover" />
          {/* Dark scrim: bottom 70% gradient so the headline stays readable */}
          <div className="absolute inset-x-0 bottom-0 h-[70%] bg-gradient-to-t from-black/80 via-black/40 to-transparent" aria-hidden="true" />
          <div className="hero-content-parallax relative z-10 flex h-full flex-col justify-end p-5 lg:p-10">
            <h1 className="animate-fade-up font-bengali text-[30px] leading-[36px] font-bold tracking-[-0.01em] text-white lg:text-[40px] lg:leading-[48px]">
              সাতক্ষীরা মেডিকেল কলেজ
            </h1>
            <p className="animate-fade-up mt-2 font-bengali text-sm text-white/85" style={{ animationDelay: '80ms' }}>
              মিল ম্যানেজমেন্ট সিস্টেম
            </p>
            <div className="animate-fade-up mt-4 flex flex-wrap gap-2" style={{ animationDelay: '160ms' }}>
              <span className="rounded-full border border-white/30 bg-white/10 px-3 py-1 font-bengali text-xs font-medium text-white backdrop-blur-sm">রোল</span>
              <span className="rounded-full border border-white/30 bg-white/10 px-3 py-1 font-bengali text-xs font-medium text-white backdrop-blur-sm">মিল</span>
              <span className="rounded-full border border-white/30 bg-white/10 px-3 py-1 font-bengali text-xs font-medium text-white backdrop-blur-sm">পেমেন্ট</span>
            </div>
          </div>
        </section>

        {/* Form — right 45% on desktop, below the banner on mobile */}
        <main className="flex flex-1 items-center justify-center bg-transparent px-4 py-8 lg:w-[45%] lg:px-8">
          <div className={`w-full max-w-md transition-all duration-700 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}`}>
            {/* ── Brand mark (desktop only; the hero carries it on mobile) ── */}
            <div className="mb-6 hidden items-center gap-3 lg:flex">
              <div className="btn-gradient flex h-9 w-9 items-center justify-center rounded-md text-white transition-transform hover:scale-105">
                <UtensilsCrossed className="h-5 w-5" />
              </div>
              <p className="font-bengali text-sm font-semibold text-ink-secondary">
                মিল ম্যানেজমেন্ট সিস্টেম
              </p>
            </div>

          {/* ── Auth Card ── */}
          <Card className="glass-card border border-hairline shadow-sm rounded-lg overflow-hidden">
            <CardContent className="p-0">
              <Tabs defaultValue="login" onValueChange={() => playClickSound()} className="w-full">
                <TabsList className={`grid w-full ${signupEnabled ? 'grid-cols-3' : 'grid-cols-2'} rounded-md bg-sunken p-1 h-12`}>
                  <TabsTrigger value="login" className="font-bengali gap-1 py-2 text-xs rounded-md data-[state=active]:bg-brand-700 data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">
                    <LogIn className="h-3 w-3" /> লগইন
                  </TabsTrigger>
                  {signupEnabled && (
                    <TabsTrigger value="signup" className="font-bengali gap-1 py-2 text-xs rounded-md data-[state=active]:bg-brand-700 data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">
                      <UserPlus className="h-3 w-3" /> রেজিঃ
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="admin" className="font-bengali gap-1 py-2 text-xs rounded-md data-[state=active]:bg-brand-700 data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">
                    <ShieldCheck className="h-3 w-3" /> অ্যাডমিন
                  </TabsTrigger>
                </TabsList>

                <div className="p-6">
                  {/* ── LOGIN ── */}
                  <TabsContent value="login" className="mt-0 animate-fade-in">
                    {showForgot ? (
                      <>
                        {/* Step indicator */}
                        <div className="flex items-center justify-center gap-2 pb-4">
                          {['ইমেইল', 'লিংক', 'পাসওয়ার্ড'].map((label, i) => {
                            const stepIndex = { email: 0, otp: 1, newpass: 2 }[forgotStep];
                            const isActive = i === stepIndex;
                            const isDone = i < stepIndex;
                            return (
                              <div key={label} className="flex items-center gap-1.5">
                                <div className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-all duration-300 ${isActive ? 'bg-brand-700 text-primary-foreground' : isDone ? 'bg-brand-100 text-brand-700' : 'bg-secondary text-muted-foreground'}`}>
                                  {isDone ? '✓' : i + 1}
                                </div>
                                <span className={`text-xs font-bengali ${isActive ? 'text-brand-700 font-semibold' : 'text-muted-foreground'}`}>{label}</span>
                                {i < 2 && <div className={`w-6 h-0.5 ${isDone ? 'bg-brand-700' : 'bg-border'}`} />}
                              </div>
                            );
                          })}
                        </div>

                        {forgotStep === 'email' && (
                          <form onSubmit={handleForgotSendCode} className="space-y-4">
                            <div className="text-center pb-2">
                              <Lock className="h-10 w-10 text-primary mx-auto mb-2" />
                              <h3 className="font-bengali font-semibold text-lg">পাসওয়ার্ড ভুলে গেছেন?</h3>
                              <p className="text-sm text-muted-foreground font-bengali mt-1">আপনার ইমেইল অথবা রোল নম্বর দিন। ওটিপি কোড তৈরি করে পাসওয়ার্ড রিসেট করা হবে।</p>
                            </div>
                            <div className="space-y-2">
                              <Label className="font-bengali text-sm">ইমেইল অথবা রোল নম্বর</Label>
                              <div className="relative group">
                                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                                <Input
                                  type="text"
                                  value={forgotEmail}
                                  onChange={e => setForgotEmail(e.target.value)}
                                  required
                                  className={inputCls}
                                  placeholder="your@email.com অথবা রোল নম্বর (যেমন: 12)"
                                  autoFocus
                                />
                              </div>
                            </div>
                            <Button type="submit" className="w-full font-bengali h-12 rounded-md shadow-sm press" disabled={loading}>
                              {loading ? <LoadingSpinner /> : '📧 ওটিপি কোড পাঠান'}
                            </Button>
                            <Button type="button" variant="ghost" className="w-full font-bengali text-sm gap-1" onClick={resetForgotState}>
                              <ArrowLeft className="h-3.5 w-3.5" /> লগইনে ফিরে যান
                            </Button>
                          </form>
                        )}
                        {forgotStep === 'otp' && (
                          <form onSubmit={(e) => { e.preventDefault(); setForgotStep('newpass'); }} className="space-y-4">
                            <div className="text-center pb-2">
                              <Mail className="h-10 w-10 text-primary mx-auto mb-2" />
                              <h3 className="font-bengali font-semibold text-lg">কোড যাচাই করুন</h3>
                              <p className="text-sm text-muted-foreground font-bengali mt-1">
                                আপনার ৬ সংখ্যার ভেরিফিকেশন কোড নিচে দিন
                              </p>
                            </div>

                            {receivedOtpCode && (
                              <div className="bg-brand-50 border border-hairline rounded-md p-3 text-center space-y-2 animate-fade-in shadow-sm">
                                <p className="text-xs text-muted-foreground font-bengali">
                                  {emailSentStatus ? '📧 আপনার ইমেইলে পাঠানো ওটিপি কোড:' : '🔑 আপনার ওটিপি রিকভারি কোড:'}
                                </p>
                                <div className="flex items-center justify-center gap-2">
                                  <span className="font-data text-2xl font-bold tracking-widest text-brand-700 bg-sunken px-3.5 py-1 rounded-md border border-hairline shadow-sm">
                                    {receivedOtpCode}
                                  </span>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="font-bengali text-xs h-9 gap-1 hover:bg-brand-50 transition-colors"
                                    onClick={() => {
                                      navigator.clipboard.writeText(receivedOtpCode);
                                      toast.success('কোড কপি করা হয়েছে!');
                                    }}
                                  >
                                    <Copy className="h-3.5 w-3.5" /> কপি
                                  </Button>
                                </div>
                                {otpCode !== receivedOtpCode && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    className="font-bengali text-xs h-7 w-full gap-1 shadow-xs"
                                    onClick={() => setOtpCode(receivedOtpCode)}
                                  >
                                    ⚡ কোড অটো-ফিল করুন
                                  </Button>
                                )}
                              </div>
                            )}

                            <div className="space-y-2">
                              <Label className="font-bengali text-sm">৬ সংখ্যার কোড</Label>
                              <Input
                                type="text" inputMode="numeric" maxLength={6}
                                value={otpCode}
                                onChange={e => setOtpCode(e.target.value.replace(/\D/g, ''))}
                                required
                                className="text-center text-2xl tracking-[0.5em] h-12 rounded-md bg-sunken border-border-strong font-data"
                                placeholder="000000"
                                autoFocus
                              />
                            </div>
                            <Button type="submit" className="w-full font-bengali h-12 rounded-md shadow-sm press" disabled={otpCode.length !== 6}>
                              ✅ পরবর্তী ধাপ (পাসওয়ার্ড সেট করুন)
                            </Button>
                            <div className="flex items-center justify-between">
                              <Button type="button" variant="ghost" size="sm" className="font-bengali text-xs gap-1" onClick={() => { setForgotStep('email'); setOtpCode(''); setReceivedOtpCode(''); }}>
                                <ArrowLeft className="h-3 w-3" /> ইমেইল পরিবর্তন
                              </Button>
                              <Button
                                type="button" variant="ghost" size="sm"
                                className="font-bengali text-xs"
                                onClick={handleResendCode}
                                disabled={resendTimer > 0 || loading}
                              >
                                {resendTimer > 0 ? `আবার পাঠাতে ${resendTimer}সে` : '🔄 আবার কোড পাঠান'}
                              </Button>
                            </div>
                          </form>
                        )}
                        {forgotStep === 'newpass' && (
                          <form onSubmit={handleVerifyAndResetPassword} className="space-y-4">
                            <div className="text-center pb-2">
                              <Lock className="h-10 w-10 text-primary mx-auto mb-2" />
                              <h3 className="font-bengali font-semibold text-lg">নতুন পাসওয়ার্ড সেট করুন</h3>
                              <p className="text-sm text-muted-foreground font-bengali mt-1">কমপক্ষে ৬ অক্ষরের একটি শক্তিশালী পাসওয়ার্ড দিন</p>
                            </div>
                            <div className="space-y-2">
                              <Label className="font-bengali text-sm">নতুন পাসওয়ার্ড</Label>
                              <div className="relative group">
                                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                                <Input
                                  type={showNewPassword ? 'text' : 'password'}
                                  value={newPassword}
                                  onChange={e => setNewPassword(e.target.value)}
                                  required
                                  minLength={6}
                                  className={`${inputCls} pr-10`}
                                  placeholder="কমপক্ষে ৬ অক্ষর"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowNewPassword(!showNewPassword)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                                  title={showNewPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                                >
                                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                              </div>
                              {newPassword && (
                                <div className="flex gap-1 mt-1">
                                  {[1, 2, 3, 4].map(i => (
                                    <div key={i} className={`h-1 flex-1 rounded-full transition-all ${newPassword.length >= i * 3 ? (newPassword.length >= 10 ? 'bg-brand-700' : newPassword.length >= 8 ? 'bg-warning' : 'bg-danger') : 'bg-border'}`} />
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="space-y-2">
                              <Label className="font-bengali text-sm">পাসওয়ার্ড নিশ্চিত করুন</Label>
                              <div className="relative group">
                                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                                <Input
                                  type={showConfirmPassword ? 'text' : 'password'}
                                  value={confirmNewPassword}
                                  onChange={e => setConfirmNewPassword(e.target.value)}
                                  required
                                  minLength={6}
                                  className={`${inputCls} pr-10`}
                                  placeholder="আবার লিখুন"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                                  title={showConfirmPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                                >
                                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                              </div>
                              {confirmNewPassword && newPassword !== confirmNewPassword && (
                                <p className="text-xs text-destructive font-bengali">⚠️ পাসওয়ার্ড মিলছে না</p>
                              )}
                            </div>
                            <Button type="submit" className="w-full font-bengali h-12 rounded-md shadow-sm press" disabled={loading || newPassword.length < 6 || newPassword !== confirmNewPassword}>
                              {loading ? <LoadingSpinner /> : '🔒 পাসওয়ার্ড পরিবর্তন করুন'}
                            </Button>
                          </form>
                        )}
                      </>
                    ) : (
                      <form onSubmit={handleLogin} className="space-y-4">
                        <div className="space-y-2">
                          <Label className="font-bengali text-sm">ইমেইল</Label>
                          <div className="relative group">
                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                            <Input type="email" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required className={inputCls} placeholder="your@email.com" />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label className="font-bengali text-sm">পাসওয়ার্ড</Label>
                          <div className="relative group">
                            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                            <Input
                              type={showLoginPassword ? 'text' : 'password'}
                              value={loginPassword}
                              onChange={e => setLoginPassword(e.target.value)}
                              required
                              className={`${inputCls} pr-10`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowLoginPassword(!showLoginPassword)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                              title={showLoginPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                            >
                              {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>
                        <Button type="submit" className="w-full font-bengali h-12 rounded-md shadow-sm gap-2 text-base font-semibold press" disabled={loading}>
                          {loading ? <LoadingSpinner /> : <><LogIn className="h-4 w-4" /> লগইন করুন</>}
                        </Button>
                        <button type="button" className="w-full text-sm text-primary hover:text-primary/80 font-bengali transition-all py-1 hover:tracking-wide" onClick={() => setShowForgot(true)}>
                          পাসওয়ার্ড ভুলে গেছেন?
                        </button>
                      </form>
                    )}
                  </TabsContent>

                  {/* ── SIGNUP ── */}
                  <TabsContent value="signup" className="mt-0 animate-fade-in">
                    <form onSubmit={handleSignup} className="space-y-3.5">
                      <div className="space-y-2">
                        <Label className="font-bengali text-sm">পুরো নাম</Label>
                        <div className="relative group">
                          <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                          <Input value={fullName} onChange={e => setFullName(e.target.value)} required className={inputCls} placeholder="আপনার নাম" />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className="font-bengali text-sm">রোল নম্বর</Label>
                        <div className="relative group">
                          <GraduationCap className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                          <Input value={rollNumber} onChange={e => setRollNumber(e.target.value)} placeholder="e.g. 123" className={inputCls} />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className="font-bengali text-sm">ইমেইল</Label>
                        <div className="relative group">
                          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                          <Input type="email" value={signupEmail} onChange={e => setSignupEmail(e.target.value)} required className={inputCls} />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className="font-bengali text-sm">পাসওয়ার্ড</Label>
                        <div className="relative group">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                          <Input type="password" value={signupPassword} onChange={e => setSignupPassword(e.target.value)} required minLength={6} className={inputCls} />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-2">
                          <Label className="font-bengali text-sm">Year</Label>
                          <Select value={year} onValueChange={setYear}>
                            <SelectTrigger className="h-12 rounded-md bg-sunken border-border-strong"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {['1st', '2nd', '3rd', '4th', '5th'].map(y => <SelectItem key={y} value={y}>{y} Year</SelectItem>)}
                              <SelectItem value="extra">Extra</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label className="font-bengali text-sm">লিঙ্গ</Label>
                          <Select value={gender} onValueChange={setGender}>
                            <SelectTrigger className="h-12 rounded-md bg-sunken border-border-strong"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="male">ছেলে (Boys)</SelectItem>
                              <SelectItem value="female">মেয়ে (Girls)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <Button type="submit" className="w-full font-bengali h-12 rounded-md shadow-sm gap-2 text-base font-semibold press" disabled={loading}>
                        {loading ? <LoadingSpinner /> : <><UserPlus className="h-4 w-4" /> রেজিস্ট্রেশন করুন</>}
                      </Button>
                    </form>
                  </TabsContent>

                  {/* ── ADMIN ── */}
                  <TabsContent value="admin" className="mt-0 animate-fade-in">
                    <form onSubmit={handleAdminLogin} className="space-y-4">
                      <div className="flex items-center gap-2 p-3 rounded-md bg-danger-bg border border-hairline text-danger text-sm font-bengali">
                        <ShieldCheck className="h-5 w-5 shrink-0" />
                        <span>মিল ম্যানেজার, সুপার অ্যাডমিন বা মাস্টার আইডি দিয়ে লগইন করুন।</span>
                      </div>
                      <div className="space-y-2">
                        <Label className="font-bengali text-sm">ইমেইল বা মাস্টার আইডি</Label>
                        <div className="relative group">
                          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-destructive transition-colors" />
                          <Input type="text" value={adminEmail} onChange={e => setAdminEmail(e.target.value)} required className={inputCls} placeholder="admin@example.com বা superadmin" autoComplete="username" />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className="font-bengali text-sm">পাসওয়ার্ড</Label>
                        <div className="relative group">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-destructive transition-colors" />
                          <Input type="password" value={adminPassword} onChange={e => setAdminPassword(e.target.value)} required className={inputCls} autoComplete="current-password" />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className="font-bengali text-sm">Dedicated Admin Password <span className="text-xs text-muted-foreground">(শুধু মিল ম্যানেজারের জন্য)</span></Label>
                        <div className="relative group">
                          <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-destructive transition-colors" />
                          <Input type="password" value={adminPortalPassword} onChange={e => setAdminPortalPassword(e.target.value)} className={inputCls} placeholder="সুপার অ্যাডমিন/মাস্টার হলে খালি রাখুন" />
                        </div>
                      </div>
                      <Button type="submit" className="w-full font-bengali h-12 rounded-md bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sm gap-2 text-base font-semibold press" disabled={loading}>
                        {loading ? <LoadingSpinner /> : <><ShieldCheck className="h-4 w-4" /> অ্যাডমিন লগইন</>}
                      </Button>
                    </form>
                  </TabsContent>
                </div>
              </Tabs>
            </CardContent>
          </Card>

          {/* ── View as: guest read-only preview, no login ── */}
          <a
            href="/view"
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-600 via-blue-600 to-fuchsia-600 px-6 py-3.5 font-bengali font-bold text-white shadow-lg transition hover:scale-[1.02]"
          >
            👀 View as — শুধু দেখুন
            <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">login ছাড়া</span>
          </a>

          {/* ── Footer ── */}
          <div className="text-center mt-6 space-y-1">
            <p className="text-xs text-ink-muted font-bengali">
              © ২০২৫ সাতক্ষীরা মেডিকেল কলেজ মিল ম্যানেজমেন্ট সিস্টেম
            </p>
            <p className="text-[11px] text-ink-muted">
              Developed by <span className="font-semibold text-brand-700">Al Shariear Khan Peal</span>
            </p>
          </div>
          </div>
        </main>
      </div>

      {/* ── Quick Download FAB ── */}
      <div className="fixed bottom-4 right-4 flex gap-2 z-50 animate-fade-in-up" style={{ animationDelay: '1.2s' }}>
        <button
          onClick={async () => {
            toast.info('ডাউনলোড হচ্ছে...');
            try {
              const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || "https://hcbsbgjlkqugwlkilinq.supabase.co"}/functions/v1/download-meal-sheet?gender=male`);
              if (!res.ok) throw new Error('No data');
              const { profiles, meals, extraMeals, date } = await res.json();
              const isFeastDay = isDefaultFeastDay(date);
              await generateMealExcel(profiles, meals, 'male', ['1st','2nd','3rd','4th','5th','extra'], date, 'boys_all', extraMeals || [], isFeastDay);
              toast.success('Boys Excel ডাউনলোড হয়েছে!');
            } catch { toast.error('ডাটা পাওয়া যায়নি'); }
          }}
          className="btn-gradient inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bengali shadow-sm press"
        >
          <Download className="h-3.5 w-3.5" /> Boys
        </button>
        <button
          onClick={async () => {
            toast.info('ডাউনলোড হচ্ছে...');
            try {
              const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || "https://hcbsbgjlkqugwlkilinq.supabase.co"}/functions/v1/download-meal-sheet?gender=female`);
              if (!res.ok) throw new Error('No data');
              const { profiles, meals, extraMeals, date } = await res.json();
              const isFeastDay = isDefaultFeastDay(date);
              await generateMealExcel(profiles, meals, 'female', ['1st','2nd','3rd','4th','5th','extra'], date, 'girls_all', extraMeals || [], isFeastDay);
              toast.success('Girls Excel ডাউনলোড হয়েছে!');
            } catch { toast.error('ডাটা পাওয়া যায়নি'); }
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-sunken text-ink border border-hairline px-4 py-2.5 text-xs font-bengali shadow-sm press hover:bg-surface-3"
        >
          <Download className="h-3.5 w-3.5" /> Girls
        </button>
      </div>
    </div>
  );
}
