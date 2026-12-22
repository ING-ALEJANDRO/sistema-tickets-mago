document.addEventListener('DOMContentLoaded', () => {
    const { apiFetch, showAlert, clearAlert } = window.BoletajeUI;

    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;
    const PHONE_10_DIGITS = /^\d{10}$/;
    const PASSWORD_POLICY = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

    const loginForm = document.getElementById('form-login');
    if (loginForm) {
        const alertEl = document.getElementById('login-alert');
        const submitBtn = loginForm.querySelector('button[type="submit"]');

        const params = new URLSearchParams(window.location.search);
        if (params.get('reason') === 'session_replaced') {
            showAlert(
                alertEl,
                'Tu sesión se cerró porque se inició sesión en otro dispositivo.',
                'warn'
            );
            window.history.replaceState({}, document.title, window.location.pathname);
        }

        loginForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            clearAlert(alertEl);
            submitBtn.disabled = true;

            try {
                const { payload } = await apiFetch('/api/auth/login', {
                    method: 'POST',
                    body: {
                        correo: loginForm.correo.value.trim().toLowerCase(),
                        password: loginForm.password.value
                    }
                });
                const nextUrl = loginForm.dataset.next || '/';
                const rol = payload?.data?.usuario?.rol;
                window.location.href =
                    nextUrl === '/' && (rol === 'ADMIN' || rol === 'AUDITOR') ? '/admin' : nextUrl;
            } catch (err) {
                showAlert(alertEl, err.message, 'err');
                submitBtn.disabled = false;
            }
        });
    }

    const registerForm = document.getElementById('form-register');
    if (registerForm) {
        const alertEl = document.getElementById('register-alert');
        const submitBtn = registerForm.querySelector('button[type="submit"]');

        registerForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            clearAlert(alertEl);

            const nombreCompleto = registerForm.nombreCompleto.value.trim();
            const correo = registerForm.correo.value.trim().toLowerCase();
            const telefonoLimpio = registerForm.telefono.value.replace(/\D/g, '');
            const password = registerForm.password.value;
            const confirmInput = registerForm.confirmPassword;

            if (nombreCompleto.length < 3 || /^\d+$/.test(nombreCompleto)) {
                showAlert(alertEl, 'Ingresa un nombre completo válido.', 'warn');
                registerForm.nombreCompleto.focus();
                return;
            }

            if (!EMAIL_REGEX.test(correo)) {
                showAlert(alertEl, 'Ingresa un correo electrónico válido (ejemplo@dominio.com).', 'warn');
                registerForm.correo.focus();
                return;
            }

            if (telefonoLimpio.length > 0 && !PHONE_10_DIGITS.test(telefonoLimpio)) {
                showAlert(alertEl, 'El teléfono debe contener exactamente 10 dígitos.', 'warn');
                registerForm.telefono.focus();
                return;
            }

            if (!PASSWORD_POLICY.test(password)) {
                showAlert(
                    alertEl,
                    'La contraseña debe tener al menos 8 caracteres, incluyendo al menos una letra y un número.',
                    'warn'
                );
                registerForm.password.focus();
                return;
            }

            if (confirmInput && password !== confirmInput.value) {
                showAlert(alertEl, 'Las contraseñas no coinciden.', 'warn');
                confirmInput.focus();
                return;
            }

            submitBtn.disabled = true;

            try {
                await apiFetch('/api/auth/register', {
                    method: 'POST',
                    body: {
                        nombreCompleto,
                        correo,
                        telefono: telefonoLimpio,
                        password
                    }
                });
                window.location.href = '/';
            } catch (err) {
                showAlert(alertEl, err.message, 'err');
                submitBtn.disabled = false;
            }
        });
    }
});