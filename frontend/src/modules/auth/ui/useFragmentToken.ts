// Token de un enlace `/register#token=…` o `/reset-password#token=…` (plan-frontend F4, tarea 5).
//
// - Se lee una sola vez, en el estado inicial del componente: solo vive en su memoria. Nunca se
//   persiste, ni se registra, ni forma parte de una query key.
// - Tras montar se quita de la barra de direcciones con una navegación `replace` del router, que en
//   el navegador es `history.replaceState`: el router y la URL quedan coherentes y no se añade una
//   entrada al historial. Con el doble montaje de `StrictMode` el estado se conserva y la segunda
//   limpieza no cambia nada.
// - Si hay sesión, el guard redirige con `replace` antes de montar la página, y el fragmento
//   desaparece con esa redirección.
// - Sin token, o tras recargar (ya no está en la URL), devuelve `null` (D-38).
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Formato de los tokens opacos del backend (base64url, hasta 256 caracteres).
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{1,256}$/u;

export function readFragmentToken(hash: string): string | null {
  const token = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash).get('token');
  return token !== null && TOKEN_FORMAT.test(token) ? token : null;
}

export function useFragmentToken(): string | null {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => readFragmentToken(location.hash));
  const hasFragment = location.hash !== '';

  useEffect(() => {
    if (hasFragment) {
      void navigate(
        { pathname: location.pathname, search: location.search, hash: '' },
        { replace: true, state: location.state as unknown },
      );
    }
  }, [hasFragment, location.pathname, location.search, location.state, navigate]);

  return token;
}
