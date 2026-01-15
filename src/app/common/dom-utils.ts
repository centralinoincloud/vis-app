export const getParentByIdRecursive: (element: (HTMLElement | null), id: string) => (HTMLElement | null) =
  (element, id) => !element || element.id == id ? element : getParentByIdRecursive(element.parentElement, id);

export const getParentByClassRecursive: (element: (HTMLElement | null), _class: string) => (HTMLElement | null) =
  (element, _class) => !element || element.classList.contains(_class) ? element : getParentByClassRecursive(element.parentElement, _class);
