'use client';

import React, { useState, useEffect, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [captchaInput, setCaptchaInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [captchaUrl, setCaptchaUrl] = useState<string | null>(null);
  const [isLoadingCaptcha, setIsLoadingCaptcha] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isFetchingCaptchaRef = useRef(false);
  const hasMountedRef = useRef(false);

  const loadCaptcha = async (force = false) => {
    if (isFetchingCaptchaRef.current && !force) return;
    isFetchingCaptchaRef.current = true;
    setIsLoadingCaptcha(true);
    setCaptchaInput('');

    try {
      const res = await fetch('/api/auth/captcha', {
        method: 'GET',
        cache: 'no-store',
      });
      const data = await res.json();
      if (res.ok && data.captchaUrl) {
        setCaptchaUrl(data.captchaUrl);
      } else {
        setErrorMessage(data.error || 'تعذر جلب رمز التحقق');
      }
    } catch {
      setErrorMessage('فشل في الاتصال بخادم الجامعة، تأكد من اتصال الإنترنت');
    } finally {
      setIsLoadingCaptcha(false);
      isFetchingCaptchaRef.current = false;
    }
  };

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      loadCaptcha();
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanStudentId = studentId.trim();
    const cleanCaptcha = captchaInput.trim();

    if (!cleanStudentId) {
      setErrorMessage('يرجى إدخال الرقم الجامعي');
      return;
    }
    if (!password) {
      setErrorMessage('يرجى إدخال كلمة المرور');
      return;
    }
    if (!cleanCaptcha) {
      setErrorMessage('يرجى إدخال رمز التحقق (CAPTCHA)');
      return;
    }

    startTransition(async () => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId: cleanStudentId,
            password,
            captchaInput: cleanCaptcha,
          }),
        });

        const data = await res.json();

        if (res.ok && data.success) {
          router.push('/dashboard');
        } else {
          setErrorMessage(
            data.error || 'رمز التحقق أو كلمة المرور غير صحيحة. تم تحديث الرمز، يرجى إعادة المحاولة.'
          );
          loadCaptcha(true);
        }
      } catch {
        setErrorMessage('تعذر الاتصال بالبوابة، يرجى المحاولة بعد قليل');
        loadCaptcha(true);
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] grid grid-cols-1 lg:grid-cols-12">
      {/* Right Architectural Brand Panel (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 bg-primary text-white p-10 xl:p-14 flex-col justify-between relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.06] pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 2px 2px, #ffffff 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center">
            <span className="material-symbols-outlined text-2xl text-teal-300">school</span>
          </div>
          <div>
            <p className="font-bold text-base leading-tight">جامعة مؤتة</p>
            <p className="text-xs text-slate-300">وحدة القبول والتسجيل</p>
          </div>
        </div>

        <div className="relative z-10 space-y-6 my-auto py-12">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/10 text-teal-200 border border-white/10">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
              بوابة الطالب الأكاديمية الحديثة
            </span>
            <h1 className="text-3xl xl:text-4xl font-bold leading-snug tracking-tight">
              كل خدماتك الأكاديمية في واجهة واحدة منظمة وسريعة
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed max-w-md">
              تابع معدلك التراكمي، جدول المحاضرات والامتحانات، خطتك الدراسية، خريطة التخرج، والتسجيل الإلكتروني بربط مباشر وآمن مع خادم الجامعة.
            </p>
          </div>

          <div className="space-y-3 pt-4 border-t border-white/10">
            {[
              {
                icon: 'verified_user',
                title: 'حماية كاملة لبياناتك',
                desc: 'لا يتم حفظ كلمة المرور أو أي بيانات أكاديمية على أي خادم خارجي.',
              },
              {
                icon: 'sync',
                title: 'مزامنة مباشرة مع البوابة الرسمية',
                desc: 'جلسة مشفرة بتقنية HttpOnly مع ربط حي بجريدة المواد والشعب.',
              },
              {
                icon: 'alt_route',
                title: 'تخطيط أكاديمي ذكي للتخرج',
                desc: 'تحقق تلقائي من المتطلبات السابقة وسقوف الساعات الفصلية.',
              },
            ].map((feat) => (
              <div key={feat.title} className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0 mt-0.5">
                  <span className="material-symbols-outlined text-[18px] text-teal-300">
                    {feat.icon}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-bold text-white">{feat.title}</p>
                  <p className="text-xs text-slate-300 mt-0.5">{feat.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400 pt-6 border-t border-white/10">
          <span>عمادة القبول والتسجيل: 2372380 3 962+</span>
          <span>Mutah SIS</span>
        </div>
      </aside>

      {/* Left Login Form Area */}
      <main className="lg:col-span-7 flex flex-col justify-between p-6 sm:p-10">
        {/* Mobile Brand Header */}
        <div className="flex lg:hidden items-center justify-between pb-6">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">school</span>
            </div>
            <div>
              <p className="font-bold text-sm text-slate-900">جامعة مؤتة</p>
              <p className="text-[11px] text-slate-500">بوابة الطالب الأكاديمية</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-teal-600" />
            اتصال آمن
          </span>
        </div>

        <div className="w-full max-w-md mx-auto my-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <h2 className="text-xl font-bold text-slate-900">تسجيل الدخول</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                أدخل رقمك الجامعي وكلمة المرور ورمز التحقق للدخول إلى نظام معلومات الطلبة.
              </p>
            </div>

            {errorMessage && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-rose-600 shrink-0 mt-0.5">
                  error_outline
                </span>
                <span className="font-medium leading-relaxed">{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Student ID */}
              <div className="space-y-1.5">
                <label htmlFor="studentId" className="block text-xs font-semibold text-slate-700">
                  الرقم الجامعي
                </label>
                <div className="relative">
                  <input
                    id="studentId"
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="username"
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value.replace(/\D/g, ''))}
                    placeholder="120242222000"
                    className="w-full h-11 bg-slate-50 border border-slate-200 rounded-xl px-10 text-slate-900 text-sm font-mono tabular-nums text-left focus:outline-none focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/15 transition-all"
                    required
                  />
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                    badge
                  </span>
                </div>
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
                  كلمة المرور
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-11 bg-slate-50 border border-slate-200 rounded-xl px-10 text-slate-900 text-sm text-left focus:outline-none focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/15 transition-all"
                    required
                  />
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                    lock
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              {/* CAPTCHA */}
              <div className="space-y-1.5 pt-1">
                <label htmlFor="captcha" className="block text-xs font-semibold text-slate-700">
                  رمز التحقق (CAPTCHA)
                </label>
                <div className="flex items-center gap-2">
                  <div className="h-12 flex-1 bg-slate-50 rounded-xl flex items-center justify-center overflow-hidden border border-slate-200 p-1">
                    {isLoadingCaptcha ? (
                      <div className="flex items-center gap-2 text-slate-500 text-xs">
                        <span className="material-symbols-outlined text-[16px] animate-spin text-primary">
                          progress_activity
                        </span>
                        <span>جارٍ تحميل الرمز...</span>
                      </div>
                    ) : captchaUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={captchaUrl}
                        alt="رمز التحقق البصري"
                        className="h-full object-contain contrast-125 select-none"
                      />
                    ) : (
                      <span className="text-xs text-rose-600 font-medium">تعذر تحميل الرمز</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => loadCaptcha(true)}
                    disabled={isLoadingCaptcha}
                    title="تحديث رمز التحقق"
                    className="h-12 w-12 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <span
                      className={`material-symbols-outlined text-[20px] ${
                        isLoadingCaptcha ? 'animate-spin' : ''
                      }`}
                    >
                      refresh
                    </span>
                  </button>
                </div>

                <input
                  id="captcha"
                  type="text"
                  dir="ltr"
                  value={captchaInput}
                  onChange={(e) => setCaptchaInput(e.target.value)}
                  placeholder="أدخل الرمز الظاهر في الصورة"
                  className="w-full h-11 bg-slate-50 border border-slate-200 rounded-xl px-4 text-slate-900 text-sm font-mono tracking-widest font-bold text-center focus:outline-none focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/15 transition-all"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={isPending || isLoadingCaptcha}
                className="w-full h-11 mt-2 rounded-xl bg-primary hover:bg-primary-container text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isPending ? (
                  <>
                    <span className="material-symbols-outlined text-[18px] animate-spin">
                      progress_activity
                    </span>
                    <span>جارٍ التحقق من البيانات...</span>
                  </>
                ) : (
                  <>
                    <span>دخول البوابة الأكاديمية</span>
                    <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                  </>
                )}
              </button>
            </form>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-center gap-2 text-[11px] text-slate-500">
              <span className="material-symbols-outlined text-[16px] text-teal-600">
                verified_user
              </span>
              <span>جلسة مشفرة HttpOnly • لا يتم حفظ كلمات المرور مطلقاً</span>
            </div>
          </div>
        </div>

        <footer className="text-center pt-6 text-xs text-slate-400">
          جامعة مؤتة — نظام معلومات الطلبة
        </footer>
      </main>
    </div>
  );
}
