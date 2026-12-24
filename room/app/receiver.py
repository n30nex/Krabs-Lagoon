"""Passive serial reader. Only an explicitly configured local device can be opened."""
from threading import Event, Thread

from .room import MAX_LINE


class Lines:
    def __init__(self, accept):
        self.accept = accept
        self.pending = bytearray()
        self.discard = False

    def feed(self, chunk):
        pieces = chunk.split(b"\n")
        for i, piece in enumerate(pieces):
            if not self.discard and len(self.pending) + len(piece) <= MAX_LINE:
                self.pending.extend(piece)
            else:
                self.discard = True
                self.pending.clear()
            if i != len(pieces)-1:
                if not self.discard:
                    self.accept(bytes(self.pending).removesuffix(b"\r"))
                self.pending.clear()
                self.discard = False


class Receiver:
    def __init__(self, room, device):
        self.room, self.device = room, device
        self.stopping = Event()
        self.thread = Thread(target=self.run, daemon=True, name="room-reader")

    def start(self):
        self.thread.start()

    def stop(self):
        self.stopping.set()
        self.thread.join(timeout=3)

    def run(self):
        import serial
        while not self.stopping.is_set():
            try:
                with self.open_device(serial) as port:
                    self.room.set_serial("connected")
                    lines = Lines(self.room.ingest)
                    while not self.stopping.is_set():
                        lines.feed(port.read(max(1, min(port.in_waiting, MAX_LINE))))
            except (OSError, serial.SerialException):
                pass  # Device names and OS errors are deliberately not public diagnostics.
            finally:
                self.room.set_serial("waiting")
            self.stopping.wait(5)

    def open_device(self, serial):
        port = serial.Serial(port=None, baudrate=115200, timeout=0.5)
        port.dtr = port.rts = False
        port.port = self.device
        port.open()
        return port
