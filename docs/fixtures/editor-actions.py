"""A small local Python file for editor action review."""

from dataclasses import dataclass


@dataclass
class Character:
    name: str
    health: int = 100

    def greet(self) -> str:
        return f"Hello, {self.name}"


def create_character(name: str) -> Character:
    return Character(name=name)


hero = create_character("Orca")
message = hero.greet()
print(message)
