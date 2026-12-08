import { Router } from "express";
import jwt from "jsonwebtoken";
import { verificarToken } from "../middleware/auth.js";
import { loginRateLimit } from "../middleware/loginRateLimit.js";

const router = Router();

router.post("/login", loginRateLimit, (req, res) => {
  const { usuario, password } = req.body;

  if (
    usuario !== process.env.ADMIN_USER ||
    password !== process.env.ADMIN_PASSWORD
  ) {
    req.registerLoginFailure?.();
    return res.status(401).json({ error: "Credenciales incorrectas" });
  }

  req.clearLoginFailures?.();

  const token = jwt.sign({ usuario }, process.env.JWT_SECRET, {
    expiresIn: "8h",
  });

  res.json({ token });
});

router.get("/verify", verificarToken, (req, res) => {
  res.json({ usuario: req.usuario.usuario });
});

export default router;
