(function (window) {
  const ChrisApp = window.ChrisApp || (window.ChrisApp = {});
  ChrisApp.screens = ChrisApp.screens || {};
  const auth = ChrisApp.auth;

  function initAuth(context) {
    const elements = context.elements;
    const onAuthed = typeof context.onAuthed === "function" ? context.onAuthed : function () {};

    let mode = "login"; // login | signup | reset
    let busy = false;

    function setMessage(text, tone) {
      if (!elements.message) {
        return;
      }
      elements.message.textContent = text || "";
      elements.message.dataset.tone = tone || "info";
    }

    function applyMode() {
      const titles = {
        login: "Entrar a tu cuenta",
        signup: "Crear cuenta",
        reset: "Recuperar contraseña",
        recover: "Define tu nueva contraseña"
      };
      const submitLabels = {
        login: "Entrar",
        signup: "Crear cuenta",
        reset: "Enviar enlace",
        recover: "Guardar contraseña"
      };

      if (elements.title) {
        elements.title.textContent = titles[mode];
      }
      if (elements.submit) {
        elements.submit.textContent = submitLabels[mode];
      }

      // El campo de contraseña se oculta solo en modo reset (pedir enlace).
      if (elements.passwordField) {
        elements.passwordField.hidden = mode === "reset";
      }
      // El correo no se pide al definir la nueva contraseña (modo recover).
      if (elements.emailField) {
        elements.emailField.hidden = mode === "recover";
      }
      if (elements.password) {
        elements.password.setAttribute(
          "autocomplete",
          (mode === "signup" || mode === "recover") ? "new-password" : "current-password"
        );
      }

      // Pestañas activas (se ocultan al definir nueva contraseña).
      elements.tabs.forEach((tab) => {
        const isActive = tab.dataset.authTab === mode;
        tab.classList.toggle("is-active", isActive);
        tab.setAttribute("aria-selected", String(isActive));
        tab.hidden = mode === "recover";
      });

      if (elements.resetLink) {
        elements.resetLink.hidden = mode === "reset" || mode === "recover";
      }
      if (elements.backLink) {
        elements.backLink.hidden = mode !== "reset";
      }

      setMessage("", "info");
    }

    function setBusy(value) {
      busy = value;
      if (elements.submit) {
        elements.submit.disabled = value;
        elements.submit.classList.toggle("is-loading", value);
      }
    }

    function setMode(nextMode) {
      mode = nextMode;
      applyMode();
    }

    async function handleSubmit(event) {
      if (event) {
        event.preventDefault();
      }
      if (busy) {
        return;
      }

      const email = elements.email ? elements.email.value.trim() : "";
      const password = elements.password ? elements.password.value : "";

      const needsEmail = mode === "login" || mode === "signup" || mode === "reset";
      const needsPassword = mode === "login" || mode === "signup" || mode === "recover";

      if (needsEmail && !email) {
        setMessage("Escribe tu correo.", "error");
        return;
      }
      if (needsPassword && password.length < 6) {
        setMessage("La contraseña debe tener al menos 6 caracteres.", "error");
        return;
      }

      setBusy(true);

      try {
        if (mode === "login") {
          setMessage("Entrando...", "info");
          await auth.signIn(email, password);
          // El listener onChange en app.js dispara onAuthed.
        } else if (mode === "signup") {
          setMessage("Creando cuenta...", "info");
          const data = await auth.signUp(email, password);
          if (data && data.session) {
            // Sesion inmediata (confirmacion de correo desactivada).
            setMessage("Cuenta creada.", "success");
          } else {
            // Requiere confirmar correo.
            setMessage("Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesion.", "success");
            setMode("login");
          }
        } else if (mode === "reset") {
          setMessage("Enviando...", "info");
          await auth.resetPassword(email);
          setMessage("Si el correo existe, te enviamos un enlace para restablecer la contraseña.", "success");
          setMode("login");
        } else if (mode === "recover") {
          setMessage("Guardando...", "info");
          await auth.updatePassword(password);
          await auth.signOut().catch(function () {});
          setMessage("Contraseña actualizada. Inicia sesion con la nueva.", "success");
          setMode("login");
        }
      } catch (error) {
        setMessage(error.message || "No se pudo completar la accion.", "error");
      } finally {
        setBusy(false);
      }
    }

    // Listeners
    if (elements.form) {
      elements.form.addEventListener("submit", handleSubmit);
    }
    elements.tabs.forEach((tab) => {
      tab.addEventListener("click", () => setMode(tab.dataset.authTab));
    });
    if (elements.resetLink) {
      elements.resetLink.addEventListener("click", () => setMode("reset"));
    }
    if (elements.backLink) {
      elements.backLink.addEventListener("click", () => setMode("login"));
    }

    function show(message) {
      if (elements.root) {
        elements.root.hidden = false;
        elements.root.setAttribute("aria-hidden", "false");
      }
      document.body.classList.add("auth-locked");
      setMode("login");
      if (message) {
        setMessage(message, "info");
      }
      if (elements.email) {
        window.setTimeout(() => elements.email.focus(), 50);
      }
    }

    function hide() {
      if (elements.root) {
        elements.root.hidden = true;
        elements.root.setAttribute("aria-hidden", "true");
      }
      document.body.classList.remove("auth-locked");
      if (elements.form) {
        elements.form.reset();
      }
    }

    // El usuario volvio desde el enlace de recuperacion: pide nueva contraseña.
    function showRecovery() {
      if (elements.root) {
        elements.root.hidden = false;
        elements.root.setAttribute("aria-hidden", "false");
      }
      document.body.classList.add("auth-locked");
      setMode("recover");
      setMessage("Ingresa tu nueva contraseña.", "info");
      if (elements.password) {
        window.setTimeout(() => elements.password.focus(), 50);
      }
    }

    applyMode();

    return {
      show,
      hide,
      showRecovery,
      setMessage,
      notifyAuthed: onAuthed
    };
  }

  ChrisApp.screens.auth = {
    init: initAuth
  };
})(window);
