/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { buyerFirstName, shortProductName } from "./display-name";

describe("shortProductName", () => {
  test("discreet mode: sensitive names show only the first word", () => {
    expect(shortProductName("Gatilhos Sexuais", "short")).toBe("Gatilhos");
    expect(shortProductName("Sussurros Proibidos", "short")).toBe("Sussurros");
    expect(shortProductName("Palavras de Tentação - Sedução Erótica e mais", "short")).toBe("Palavras");
    expect(shortProductName("Reconquista Proibida", "short")).toBe("Reconquista");
    expect(shortProductName("Manifestação Proibida", "short")).toBe("Manifestação");
  });
  test("sensitive first word becomes Produto", () => {
    expect(shortProductName("Sedução Sussurrada", "short")).toBe("Produto");
  });
  test("short mode examples", () => {
    expect(shortProductName("Kit PEI em Trilha - Plano Educacional", "short")).toBe("Kit PEI");
    expect(shortProductName("Antes Só do que Mal Amada", "short")).toBe("Antes Só");
    expect(shortProductName("Cerâmica Fria: Guia Completo", "short")).toBe("Cerâmica Fria");
    expect(shortProductName("Livro: O Peso da Cama Feita", "short")).toBe("O Peso");
    expect(shortProductName("20 Moldes de Sapatinhos para Bebês", "short")).toBe("20 Moldes");
  });
  test("full mode shows the real name", () => {
    expect(shortProductName("Gatilhos Sexuais", "full")).toBe("Gatilhos Sexuais");
    expect(shortProductName("Antes Só do que Mal Amada", "full")).toBe("Antes Só do que Mal Amada");
  });
  test("buyer shows first name only, never email", () => {
    expect(buyerFirstName("Maria Silva Souza")).toBe("Maria");
    expect(buyerFirstName("maria@x.com")).toBeNull();
    expect(buyerFirstName(null)).toBeNull();
  });
});
