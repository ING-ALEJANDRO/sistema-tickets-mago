document.addEventListener('DOMContentLoaded', () => {
    const { apiFetch, showAlert, clearAlert } = window.BoletajeUI;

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
                        correo: loginForm.correo.value.trim(),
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
            submitBtn.disabled = true;

            try {
                await apiFetch('/api/auth/register', {
                    method: 'POST',
                    body: {
                        nombreCompleto: registerForm.nombreCompleto.value.trim(),
                        correo: registerForm.correo.value.trim(),
                        telefono: registerForm.telefono.value.trim(),
                        password: registerForm.password.value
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