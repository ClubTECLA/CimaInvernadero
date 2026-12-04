import React from "react";
import { BsFacebook, BsGithub, BsInstagram } from "react-icons/bs";
import teclaLogo from "../Assets/logo-tecla.png";

function Footer() {
  return (
    <footer className="footer monitorin-footer">
      <svg className="monitorin-footer__botanical monitorin-footer__botanical--left" viewBox="0 0 180 120" fill="none" aria-hidden="true">
        <path d="M4 112C54 92 78 65 169 10M37 98C20 99 10 90 7 74c17 0 28 8 30 24Zm37-23C58 73 52 60 56 45c15 8 22 19 18 30Zm34-21c0-17 8-29 24-38 2 17-5 29-24 38Zm-30 2c14 1 25-5 34-19-16-2-27 4-34 19Zm-30 27c15 2 26-3 36-17-17-3-28 2-36 17Z" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <svg className="monitorin-footer__botanical monitorin-footer__botanical--right" viewBox="0 0 180 120" fill="none" aria-hidden="true">
        <path d="M4 112C54 92 78 65 169 10M37 98C20 99 10 90 7 74c17 0 28 8 30 24Zm37-23C58 73 52 60 56 45c15 8 22 19 18 30Zm34-21c0-17 8-29 24-38 2 17-5 29-24 38Zm-30 2c14 1 25-5 34-19-16-2-27 4-34 19Zm-30 27c15 2 26-3 36-17-17-3-28 2-36 17Z" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="monitorin-footer__inner">
        <div className="monitorin-footer__brand">
          <img src={teclaLogo} alt="" />
          <span>Club TECLA</span>
        </div>
        <a className="monitorin-footer__email" href="mailto:tecla.fcqi@uabc.edu.mx">tecla.fcqi@uabc.edu.mx</a>
        <nav className="monitorin-footer__socials" aria-label="Redes sociales de TECLA">
          <a href="https://github.com/ClubTECLA" target="_blank" rel="noreferrer" aria-label="GitHub de TECLA"><BsGithub aria-hidden="true" /></a>
          <a href="https://www.facebook.com/profile.php?id=61587888058809" target="_blank" rel="noreferrer" aria-label="Facebook de TECLA"><BsFacebook aria-hidden="true" /></a>
          <a href="https://www.instagram.com/tecla.uabc/" target="_blank" rel="noreferrer" aria-label="Instagram de TECLA"><BsInstagram aria-hidden="true" /></a>
        </nav>
      </div>
    </footer>
  );
}

export default Footer;
