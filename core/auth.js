(function (window) {
  const ChrisApp = window.ChrisApp || (window.ChrisApp = {});

  function client() {
    return ChrisApp.supabaseClient.getClient();
  }

  // Traduce los errores de Supabase a mensajes claros en español.
  function friendlyError(error) {
    if (!error) {
      return "Ocurrio un error inesperado.";
    }
    const msg = String(error.message || error);
    if (/Invalid login credentials/i.test(msg)) {
      return "Correo o contraseña incorrectos.";
    }
    if (/Email not confirmed/i.test(msg)) {
      return "Confirma tu correo antes de entrar (revisa tu bandeja).";
    }
    if (/User already registered/i.test(msg)) {
      return "Ese correo ya tiene una cuenta. Inicia sesion.";
    }
    if (/Password should be at least/i.test(msg)) {
      return "La contraseña debe tener al menos 6 caracteres.";
    }
    if (/rate limit|too many/i.test(msg)) {
      return "Demasiados intentos. Espera un momento e intenta de nuevo.";
    }
    if (/sin configurar|no cargo/i.test(msg)) {
      return msg;
    }
    return msg;
  }

  async function getSession() {
    const sb = await client();
    const { data } = await sb.auth.getSession();
    return data ? data.session || null : null;
  }

  async function getUser() {
    const session = await getSession();
    return session ? session.user : null;
  }

  async function getAccessToken() {
    const session = await getSession();
    return session ? session.access_token : null;
  }

  async function signUp(email, password) {
    const sb = await client();
    const { data, error } = await sb.auth.signUp({
      email: String(email || "").trim(),
      password: String(password || "")
    });
    if (error) {
      throw new Error(friendlyError(error));
    }
    return data;
  }

  async function signIn(email, password) {
    const sb = await client();
    const { data, error } = await sb.auth.signInWithPassword({
      email: String(email || "").trim(),
      password: String(password || "")
    });
    if (error) {
      throw new Error(friendlyError(error));
    }
    return data;
  }

  async function signOut() {
    const sb = await client();
    const { error } = await sb.auth.signOut();
    if (error) {
      throw new Error(friendlyError(error));
    }
  }

  async function resetPassword(email) {
    const sb = await client();
    const redirectTo = window.location.origin + window.location.pathname;
    const { error } = await sb.auth.resetPasswordForEmail(String(email || "").trim(), {
      redirectTo
    });
    if (error) {
      throw new Error(friendlyError(error));
    }
  }

  async function updatePassword(newPassword) {
    const sb = await client();
    const { error } = await sb.auth.updateUser({ password: String(newPassword || "") });
    if (error) {
      throw new Error(friendlyError(error));
    }
  }

  async function onChange(callback) {
    const sb = await client();
    const { data } = sb.auth.onAuthStateChange((_event, session) => {
      callback(session, _event);
    });
    return data ? data.subscription : null;
  }

  ChrisApp.auth = {
    getSession,
    getUser,
    getAccessToken,
    signUp,
    signIn,
    signOut,
    resetPassword,
    updatePassword,
    onChange,
    friendlyError
  };
})(window);
