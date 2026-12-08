import Image from "next/image";
import Link from "next/link";

export default function Home() {
  return (
    <div className="-m-6 min-h-[calc(100vh-3rem)] w-[calc(100%+3rem)] bg-stone-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100" dir="rtl">
      <header className="relative z-10 flex min-h-[76px] items-center justify-between gap-3 border-b border-slate-200 bg-stone-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-950 sm:px-8 lg:px-20">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 text-[15px] font-bold text-slate-900 no-underline dark:text-slate-100 sm:text-[17px]" aria-label="أعلاف الزعيم - الرئيسية">
          <Image src="/elzaem.jpg" alt="شعار مصنع أعلاف الزعيم" width={50} height={50} className="h-10 w-10 rounded-full border border-white bg-white object-contain shadow-md ring-1 ring-[#142c4529] sm:h-12 sm:w-12" priority />
          <span>أعلاف <b className="text-rose-700 dark:text-rose-300">الزعيم</b></span>
        </Link>
        <nav className="hidden items-center gap-8 text-[13px] font-semibold text-slate-700 dark:text-slate-300 sm:flex" aria-label="التنقل الرئيسي">
          <a className="transition-colors hover:text-rose-700 dark:hover:text-rose-300" href="#products">منتجاتنا</a>
          <a className="transition-colors hover:text-rose-700 dark:hover:text-rose-300" href="#care">نصائح التربية</a>
          <a className="transition-colors hover:text-rose-700 dark:hover:text-rose-300" href="#about">عن المصنع</a>
          <a className="transition-colors hover:text-rose-700 dark:hover:text-rose-300" href="#contact">التواصل</a>
        </nav>
        <Link href="/login" className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-sm border border-slate-300 px-3 text-[11px] font-bold text-slate-700 transition-colors hover:border-rose-600 hover:text-rose-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-rose-400 dark:hover:text-rose-300 sm:px-4 sm:text-[13px]">
          دخول النظام <span className="text-base text-rose-700 dark:text-rose-300" aria-hidden="true">←</span>
        </Link>
      </header>

      <main>
        <section className="relative grid min-h-[650px] grid-cols-1 items-center gap-10 overflow-hidden bg-gradient-to-br from-stone-50 to-amber-50 px-6 py-14 dark:from-slate-950 dark:to-slate-800 sm:px-10 lg:min-h-[min(720px,calc(100vh-76px))] lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:px-28 lg:py-16">
          <div className="relative z-[1] max-w-2xl">
            <p className="mb-5 flex items-center gap-2.5 text-xs font-extrabold text-rose-700 dark:text-rose-300"><span className="h-0.5 w-6 bg-[#d7ad55]" /> خبرة تُترجم إلى عناية يومية</p>
            <div className="flex flex-wrap items-center gap-3 sm:gap-5">
              <h1 className="m-0 text-[clamp(2.8rem,7vw,6.5rem)] font-black leading-[1.08] text-slate-900 dark:text-slate-100">أعلاف الزعيم</h1>
              <div className="relative h-44 w-44 rounded-full shadow-[0_10px_28px_rgba(20,44,69,0.3)]">
                <Image src="/elzaem.jpg" alt="شعار أعلاف الزعيم" fill className="rounded-full object-cover" />
              </div>
            </div>
            <p className="mt-4 max-w-xl text-[clamp(1.25rem,2.4vw,1.95rem)] font-extrabold leading-relaxed text-rose-700 dark:text-rose-300">تغذية مدروسة، من أول يوم لحد تمام الدورة.</p>
            <p className="mt-4 max-w-lg text-sm leading-8 text-slate-600 dark:text-slate-300 sm:text-[15px]">
              نوفر أعلافًا لمراحل التربية المختلفة، باهتمام يبدأ من اختيار الخلطة المناسبة ويمتد إلى احتياجات المربي في كل يوم.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#products" className="inline-flex min-h-12 items-center justify-center gap-5 rounded-sm border border-slate-900 bg-slate-900 px-5 text-[13px] font-bold text-white no-underline transition hover:-translate-y-0.5 hover:border-rose-700 hover:bg-rose-700 dark:border-slate-700 dark:bg-slate-700 dark:hover:border-rose-600 dark:hover:bg-rose-600">اكتشف المنتجات <span aria-hidden="true">↓</span></a>
              <Link href="/login" className="inline-flex min-h-12 items-center justify-center gap-5 rounded-sm border border-slate-300 bg-transparent px-5 text-[13px] font-bold text-slate-900 no-underline transition hover:-translate-y-0.5 hover:bg-slate-900 hover:text-white dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-700">بوابة العملاء <span aria-hidden="true">↗</span></Link>
            </div>
            <div className="mt-6 inline-flex max-w-full items-center gap-4 rounded-2xl border border-slate-200 border-l-4 border-l-amber-500 bg-white/85 px-4 py-3 shadow-[0_8px_24px_rgba(20,44,69,0.09)] dark:border-slate-700 dark:bg-slate-800/90 sm:gap-5 sm:px-5" dir="ltr">
              <Image src="/mohamed.jpeg" alt="Mohamed Ibrahim" width={96} height={96} className="h-20 w-20 shrink-0 rounded-full border-2 border-white object-cover shadow-[0_4px_14px_rgba(20,44,69,0.25)] ring-1 ring-[#d7ad55] sm:h-24 sm:w-24" />
              <div className="text-left">
                <p className="m-0 text-[9px] font-bold tracking-[0.08em] text-slate-500 dark:text-slate-400 sm:text-[10px]">THIS WEBSITE CREATED BY</p>
                <p className="mb-0 mt-1 text-sm font-black text-slate-900 dark:text-slate-100 sm:text-base">MOHAMED IBRAHEM</p>
              </div>
            </div>
            <div className="mt-9 flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <span>بادئ</span><i className="h-1 w-1 rounded-full bg-[#d7ad55]" /> <span>نامي</span><i className="h-1 w-1 rounded-full bg-[#d7ad55]" /> <span>ناهي</span><i className="h-1 w-1 rounded-full bg-[#d7ad55]" /> <span>تربية منزلية</span>
            </div>
          </div>

          <div className="relative mx-auto flex w-[88%] max-w-[540px] flex-col items-center justify-center sm:w-[76%] lg:w-full" aria-label="مصنع أعلاف الزعيم">
            <div className="absolute -right-5 top-[5%] z-[1] bg-rose-700 px-3.5 py-2.5 text-[11px] font-extrabold text-white dark:bg-rose-600 sm:-right-7">من أرضنا.. لغذاءٍ أفضل</div>
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-slate-300 bg-slate-900 shadow-[16px_16px_0_#eadbb7] dark:border-slate-700 dark:bg-slate-950 dark:shadow-[16px_16px_0_#334155]">
              <Image src="/boster.jpg" alt="صورة لمصنع أعلاف" fill priority sizes="(max-width: 760px) 88vw, 42vw" className="object-cover  brightness-110 contrast-105" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0e2237]/80 via-[#0e2237]/25 to-transparent px-4 pb-4 pt-16 text-xs font-bold text-white sm:px-6 sm:pb-6">مصنع أعلاف الزعيم</div>
            </div>
            <div className="mt-5 flex w-full justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400"><span className="text-rose-700 dark:text-rose-300">01</span><span>رعاية تبدأ من العلف</span></div>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-8 bg-[#142c45] px-6 py-16 text-[#fffdf8] dark:bg-slate-900 sm:px-10 lg:grid-cols-[0.72fr_1.28fr] lg:gap-28 lg:px-36 lg:py-24" id="products">
          <div>
            <p className="mb-5 flex items-center gap-2.5 text-xs font-extrabold text-[#d7ad55]"><span className="h-0.5 w-6 bg-[#d7ad55]" /> اختيار لكل مرحلة</p>
            <h2 className="m-0 text-[clamp(1.9rem,4vw,3.1rem)] font-extrabold leading-[1.45]">من بداية التربية<br />حتى اكتمال النمو</h2>
          </div>
          <div>
            <article className="grid min-h-[90px] grid-cols-[34px_1fr_24px] items-center gap-3 border-b border-white/20 sm:grid-cols-[42px_1fr_24px] sm:gap-4">
              <span className="text-[11px] font-extrabold text-[#d7ad55]">01</span>
              <div><h3 className="m-0 text-lg font-extrabold">علف بادي</h3><p className="mt-1.5 text-xs leading-6 text-white/65">للمرحلة الأولى وبداية الرعاية.</p></div>
              <span className="text-xl text-[#d7ad55]" aria-hidden="true">↙</span>
            </article>
            <article className="grid min-h-[90px] grid-cols-[34px_1fr_24px] items-center gap-3 border-b border-white/20 sm:grid-cols-[42px_1fr_24px] sm:gap-4">
              <span className="text-[11px] font-extrabold text-[#d7ad55]">02</span>
              <div><h3 className="m-0 text-lg font-extrabold">علف نامي</h3><p className="mt-1.5 text-xs leading-6 text-white/65">للاحتياجات المتغيرة خلال النمو.</p></div>
              <span className="text-xl text-[#d7ad55]" aria-hidden="true">↙</span>
            </article>
            <article className="grid min-h-[90px] grid-cols-[34px_1fr_24px] items-center gap-3 border-b border-white/20 sm:grid-cols-[42px_1fr_24px] sm:gap-4">
              <span className="text-[11px] font-extrabold text-[#d7ad55]">03</span>
              <div><h3 className="m-0 text-lg font-extrabold">علف ناهي</h3><p className="mt-1.5 text-xs leading-6 text-white/65">للانتقال إلى المرحلة الأخيرة من الدورة.</p></div>
              <span className="text-xl text-[#d7ad55]" aria-hidden="true">↙</span>
            </article>
            <article className="grid min-h-[90px] grid-cols-[34px_1fr_24px] items-center gap-3 border-b border-white/20 sm:grid-cols-[42px_1fr_24px] sm:gap-4">
              <span className="text-[11px] font-extrabold text-[#d7ad55]">04</span>
              <div><h3 className="m-0 text-lg font-extrabold">تربية منزلية</h3><p className="mt-1.5 text-xs leading-6 text-white/65">خيارات تناسب احتياجات التربية المنزلية.</p></div>
              <span className="text-xl text-[#d7ad55]" aria-hidden="true">↙</span>
            </article>
          </div>
        </section>

        <section className="grid grid-cols-1 items-center gap-10 bg-stone-50 px-6 py-16 dark:bg-slate-900 sm:px-10 lg:grid-cols-2 lg:gap-16 lg:px-36 lg:py-24" id="care">
          <div>
            <p className="mb-5 flex items-center gap-2.5 text-xs font-extrabold text-rose-700 dark:text-rose-300"><span className="h-0.5 w-6 bg-[#d7ad55]" /> رعاية يومية أفضل</p>
            <h2 className="m-0 max-w-xl text-[clamp(1.9rem,4vw,3rem)] font-extrabold leading-[1.4] text-slate-900 dark:text-slate-100">نصائح بسيطة،<br />تفرق في دورة التربية.</h2>
            <p className="mt-4 max-w-xl text-sm leading-8 text-slate-600 dark:text-slate-300">أساسيات تساعد على تهيئة بيئة مناسبة للقطيع. اتبع دائمًا إرشادات المختص وتعليمات المنتج.</p>

            <div className="mt-7">
              <article className="grid grid-cols-[36px_1fr] gap-3 border-t border-slate-200 py-4 dark:border-slate-700 sm:grid-cols-[44px_1fr]">
                <span className="pt-1 text-[11px] font-extrabold text-rose-700 dark:text-rose-300">01</span>
                <div><h3 className="m-0 text-sm font-extrabold text-slate-900 dark:text-slate-100">ماء نظيف ومتاح</h3><p className="mb-0 mt-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">تأكد من توفر المياه ونظافة المشارب باستمرار.</p></div>
              </article>
              <article className="grid grid-cols-[36px_1fr] gap-3 border-t border-slate-200 py-4 dark:border-slate-700 sm:grid-cols-[44px_1fr]">
                <span className="pt-1 text-[11px] font-extrabold text-rose-700 dark:text-rose-300">02</span>
                <div><h3 className="m-0 text-sm font-extrabold text-slate-900 dark:text-slate-100">تهوية متوازنة</h3><p className="mb-0 mt-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">حافظ على تجدد الهواء، مع تجنب تعريض الطيور لتيارات مباشرة.</p></div>
              </article>
              <article className="grid grid-cols-[36px_1fr] gap-3 border-t border-slate-200 py-4 dark:border-slate-700 sm:grid-cols-[44px_1fr]">
                <span className="pt-1 text-[11px] font-extrabold text-rose-700 dark:text-rose-300">03</span>
                <div><h3 className="m-0 text-sm font-extrabold text-slate-900 dark:text-slate-100">فرشة جافة ونظافة دورية</h3><p className="mb-0 mt-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">تابع رطوبة الفرشة ونظف أماكن البلل للمساعدة في تقليل المشكلات الصحية.</p></div>
              </article>
              <article className="grid grid-cols-[36px_1fr] gap-3 border-y border-slate-200 py-4 dark:border-slate-700 sm:grid-cols-[44px_1fr]">
                <span className="pt-1 text-[11px] font-extrabold text-rose-700 dark:text-rose-300">04</span>
                <div><h3 className="m-0 text-sm font-extrabold text-slate-900 dark:text-slate-100">انتقال تدريجي بين الأعلاف</h3><p className="mb-0 mt-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">اختر العلف المناسب للمرحلة واتبع تعليمات العبوة أو توصية المختص عند التغيير.</p></div>
              </article>
            </div>
          </div>

          <figure className="m-0">
            <div className="relative aspect-[4/3] overflow-hidden bg-slate-900 shadow-[14px_14px_0_#eadbb7] dark:bg-slate-950 dark:shadow-[14px_14px_0_#334155]">
              <Image src="/bags.jpg" alt="منشأة لإنتاج الأعلاف" fill sizes="(max-width: 1024px) 100vw, 45vw" className="object-cover brightness-125 contrast-110" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0e2237]/90 to-transparent px-5 pb-5 pt-16 text-sm font-bold text-white sm:px-7 sm:pb-7">منشأة لإنتاج الأعلاف</div>
            </div>
            <figcaption className="mt-4 text-xs leading-6 text-slate-600 dark:text-slate-300">الرعاية الجيدة تبدأ ببيئة مناسبة ومتابعة مستمرة لاحتياجات القطيع.</figcaption>
          </figure>
        </section>

        <section className="grid grid-cols-[56px_1fr] items-center gap-5 bg-amber-50 px-6 py-16 dark:bg-slate-800 sm:grid-cols-[82px_0.9fr_1.1fr] sm:gap-8 sm:px-10 lg:gap-16 lg:px-36 lg:py-24" id="about">
          <div className="grid h-14 w-14 place-items-center rounded-full border border-amber-500 text-3xl font-black text-rose-700 dark:text-rose-300 sm:h-20 sm:w-20 sm:text-5xl">ز</div>
          <div>
            <p className="mb-4 flex items-center gap-2.5 text-xs font-extrabold text-rose-700 dark:text-rose-300"><span className="h-0.5 w-6 bg-[#d7ad55]" /> عن أعلاف الزعيم</p>
            <h2 className="m-0 text-[clamp(1.6rem,3.4vw,2.5rem)] font-extrabold leading-[1.45] text-slate-900 dark:text-slate-100">كل مرحلة لها احتياجها.<br /><em className="not-italic text-rose-700 dark:text-rose-300">ونحن نبدأ من هنا.</em></h2>
          </div>
          <p className="col-span-2 m-0 text-[13px] leading-8 text-slate-600 dark:text-slate-300 sm:col-span-1 sm:text-sm">
            نؤمن أن العناية الجيدة تبدأ بفهم دورة التربية. لذلك نقدم اختيارات متعددة من الأعلاف، ونحرص أن تكون معلومات المنتج واضحة للمربي عند الاختيار.
          </p>
        </section>

        <footer className="grid grid-cols-2 items-center gap-x-5 gap-y-4 bg-[#0e2237] px-6 py-8 text-[#fffdf8] dark:bg-slate-950 sm:grid-cols-[1fr_1.4fr_auto] sm:px-10 lg:px-28" id="contact">
          <Link href="/" className="text-[17px] font-extrabold text-white no-underline">أعلاف الزعيم<span className="mt-1 block text-[10px] font-semibold text-[#d7ad55]">تغذية لكل مرحلة</span></Link>
          <p className="col-span-2 m-0 text-xs leading-6 text-white/70 sm:col-span-1">للاستفسار عن المنتجات والتوفر، تواصل مع فريق المصنع.</p>
          <Link href="/login" className="col-start-2 row-start-1 whitespace-nowrap text-[11px] font-bold text-white no-underline hover:text-[#d7ad55] sm:col-start-auto sm:row-start-auto sm:text-[13px]">انتقل إلى النظام <span className="text-lg text-[#d7ad55]" aria-hidden="true">↗</span></Link>
          <small className="col-span-2 border-t border-white/15 pt-4 text-[10px] text-white/50 sm:col-span-3">© {new Date().getFullYear()} مصنع أعلاف الزعيم</small>
        </footer>
      </main>
    </div>
  );
}
