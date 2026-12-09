import {Platform} from 'react-native';
import * as SecureStore from 'expo-secure-store';

// Datos de acceso recordados en este equipo. En Android van cifrados en el almacén seguro del sistema (Keystore).
// En la web solo se recuerda el usuario: la contraseña la guarda el administrador de contraseñas del navegador.
const KEY = 'pos-saved-login';
export type SavedLogin = {username: string; password: string | null};

export async function readSavedLogin(): Promise<SavedLogin | null> {
  try {
    const raw = Platform.OS === 'web' ? localStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SavedLogin>;
    return typeof value.username === 'string' ? {username: value.username, password: typeof value.password === 'string' ? value.password : null} : null;
  } catch { return null; }
}

/** Se llama solo después de un inicio de sesión correcto: nunca guarda una contraseña equivocada. */
export async function rememberLogin(username: string, password: string | null) {
  try {
    if (Platform.OS === 'web') localStorage.setItem(KEY, JSON.stringify({username, password: null}));
    else await SecureStore.setItemAsync(KEY, JSON.stringify({username, password}));
  } catch { /* Recordar es una comodidad: si falla, el acceso sigue funcionando. */ }
}

export async function forgetSavedLogin() {
  try { if (Platform.OS === 'web') localStorage.removeItem(KEY); else await SecureStore.deleteItemAsync(KEY); } catch { /* sin datos guardados */ }
}
