// Placeholder until the design direction is chosen (plan phase 1): neutral on purpose.
export function HomePage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-6 text-center">
        <img
          src={`${import.meta.env.BASE_URL}brand/lockup-horizontal.svg`}
          alt=""
          width={186}
          height={60}
        />
        <h1 className="text-xl font-medium">PIXA — النسخة الجديدة قيد البناء</h1>
      </div>
    </main>
  );
}
