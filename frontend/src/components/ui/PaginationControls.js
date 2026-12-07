import { FiChevronLeft, FiChevronRight } from "react-icons/fi";

export default function PaginationControls({
  page,
  pageCount,
  onChange,
  ariaLabel,
  previousLabel = "Página anterior",
  nextLabel = "Página siguiente",
  previousText,
  nextText,
  pageText,
  className = "",
  buttonClassName = "",
  pageClassName = "",
}) {
  const parsedPageCount = Number(pageCount);
  const totalPages = Number.isFinite(parsedPageCount)
    ? Math.max(1, Math.floor(parsedPageCount))
    : 1;
  const parsedPage = Number(page);
  const currentPage = Number.isFinite(parsedPage)
    ? Math.min(totalPages, Math.max(1, Math.floor(parsedPage)))
    : 1;

  function changePage(direction) {
    onChange((current) => {
      const parsedCurrent = Number(current);
      const safeCurrent = Number.isFinite(parsedCurrent)
        ? Math.min(totalPages, Math.max(1, Math.floor(parsedCurrent)))
        : currentPage;
      return Math.min(totalPages, Math.max(1, safeCurrent + direction));
    });
  }

  return (
    <nav className={className || undefined} aria-label={ariaLabel}>
      <button
        type="button"
        className={buttonClassName || undefined}
        onClick={() => changePage(-1)}
        disabled={currentPage <= 1}
        aria-label={previousLabel}
      >
        {previousText || <FiChevronLeft aria-hidden="true" />}
      </button>
      <span className={pageClassName || undefined} aria-live="polite" aria-atomic="true">
        {pageText || <>{currentPage}<span aria-hidden="true"> / </span>{totalPages}</>}
        <span className="visually-hidden">Página {currentPage} de {totalPages}</span>
      </span>
      <button
        type="button"
        className={buttonClassName || undefined}
        onClick={() => changePage(1)}
        disabled={currentPage >= totalPages}
        aria-label={nextLabel}
      >
        {nextText || <FiChevronRight aria-hidden="true" />}
      </button>
    </nav>
  );
}
