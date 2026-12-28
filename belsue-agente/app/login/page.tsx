"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import Image from "next/image";
import PortalLogo from "@/components/PortalLogo";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Si viene un callbackUrl explícito lo respetamos; si no, al selector de
  // portales.
  const callbackUrl = searchParams.get("callbackUrl");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (!res || res.error) {
        // Mensaje genérico siempre (no distinguir email/contraseña).
        setError("Credenciales incorrectas. Revisa tu email y contraseña.");
        return;
      }

      // Todos entran por el selector de portales, salvo que vinieran de una
      // página concreta (callbackUrl).
      router.push(callbackUrl ?? "/");
      router.refresh();
    } catch {
      setError("No se ha podido iniciar sesión. Inténtalo de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  const campo =
    "w-full rounded-xl border border-gray-300 bg-white px-4 py-3.5 text-base text-gray-900 transition placeholder:text-gray-400 focus:border-belsue focus:outline-none focus:ring-4 focus:ring-belsue/10";

  return (
    <div className="flex min-h-screen flex-col bg-white lg:flex-row">
      {/* Columna de la foto: en escritorio ocupa algo más de la mitad; en
          móvil queda como una franja arriba. */}
      <div className="relative h-52 shrink-0 overflow-hidden sm:h-64 lg:h-auto lg:w-[56%]">
        <Image
          src="/login-fondo.jpg"
          alt=""
          aria-hidden="true"
          fill
          priority
          sizes="(min-width: 1024px) 56vw, 100vw"
          className="object-cover object-[60%_center]"
        />
        {/* Velo: rosado suave arriba y granate intenso abajo, donde va el
            titular. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#5a0a2a]/30 via-[#8a0c3c]/15 to-[#4a0620]/90"
        />
        <div className="animate-rise absolute inset-x-6 bottom-6 text-white sm:inset-x-10 lg:bottom-24 lg:left-[9%] lg:right-10">
          <h2 className="text-3xl font-bold tracking-tight lg:text-6xl">
            Asistente <span className="text-[#f6c6d8]">Belsué</span>
          </h2>
          <p className="mt-2 max-w-lg text-sm text-white/90 lg:mt-4 lg:text-2xl lg:leading-snug">
            Agente de IA de Belsué: apps, consulta de documentación y
            formación interna.
          </p>
        </div>
      </div>

      {/* Columna del formulario. */}
      <div className="flex flex-1 items-center justify-center px-6 py-10 lg:px-12">
        <div className="animate-rise w-full max-w-[440px]">
          {/* La mascota de El Formador, el robot, como logo del asistente. */}
          <PortalLogo
            scope="seguros"
            className="h-20 w-20 rounded-full bg-[#f6dbe6]"
          />
          <h1 className="mt-7 text-4xl font-bold tracking-tight text-gray-900">
            Inicia sesión
          </h1>
          <p className="mt-2 text-lg text-gray-500">
            Accede con tu correo de Belsué
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-gray-900">
                Email
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@belsue.es"
                required
                autoComplete="email"
                className={campo}
              />
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-gray-900">
                Contraseña
              </span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className={`${campo} pr-24`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-4 my-auto text-sm font-semibold text-belsue"
                >
                  {showPassword ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </label>

            {error && (
              <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">
                {error}
              </p>
            )}

            {/* Botón grande y redondeado de este diseño: se anulan el radio
                y el filo dorado que globals.css pone a los botones granate. */}
            <button
              type="submit"
              disabled={loading}
              className="!mt-8 flex w-full items-center justify-center gap-2 !rounded-xl !border-0 bg-belsue px-4 py-4 text-base font-semibold text-white !shadow-[0_12px_24px_-10px_rgb(138_12_60/0.55)] transition hover:bg-belsue-700 disabled:opacity-60"
            >
              {loading && (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              )}
              {loading ? "Entrando…" : "Entrar"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-gray-400">
            Uso interno · Belsué Mediación de Seguros
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
