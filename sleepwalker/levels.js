/* Sleepwalker Sam — level data
   Loaded via <script src="levels.js"> so it works over file:// without CORS errors.
   Edit levels with editor.html, which will download an updated levels.js to replace this file. */

var SW_LEVELS = [
  {
    "id": 1,
    "name": "Wake Up Call",
    "hint": "Rotate the green arrow before Sam walks past it.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 3,
            "dir": "E"
          },
          {
            "type": "exit",
            "x": 10,
            "y": 5
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 3,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 5,
            "dir": "E",
            "fixed": true
          }
        ]
      }
    ]
  },
  {
    "id": 2,
    "name": "Mind the Gap",
    "hint": "Rotate the bridge to match Sam's direction, then redirect him south.",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFHFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 4,
            "dir": "E"
          },
          {
            "type": "exit",
            "x": 10,
            "y": 6
          },
          {
            "type": "bridge",
            "x": 5,
            "y": 4,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 4,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 6,
            "dir": "E",
            "fixed": true
          }
        ]
      }
    ]
  },
  {
    "id": 3,
    "name": "Double Gap",
    "hint": "Two bridges need rotating. Work fast — Sam won't wait.",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFHHFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 4,
            "dir": "E"
          },
          {
            "type": "exit",
            "x": 10,
            "y": 6
          },
          {
            "type": "bridge",
            "x": 5,
            "y": 4,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 6,
            "y": 4,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 4,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 6,
            "dir": "E",
            "fixed": true
          }
        ]
      }
    ]
  },
  {
    "id": 4,
    "name": "Going Up",
    "hint": "Floor 1: redirect Sam to the elevator. Floor 2: bridge the gap.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 3,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 3,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 5,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "elevator",
            "x": 10,
            "y": 5,
            "toFloor": 1,
            "toX": 1,
            "toY": 3,
            "toDir": "E"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFHFFFW",
          "WFFFFFFFFFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 3,
            "dir": "E"
          },
          {
            "type": "exit",
            "x": 10,
            "y": 5
          },
          {
            "type": "bridge",
            "x": 7,
            "y": 3,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 3,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 5,
            "dir": "E",
            "fixed": true
          }
        ]
      }
    ]
  },
  {
    "id": 5,
    "name": "Sidestep",
    "hint": "Blue pieces are yours. Drag an arrow into Sam's path, then tap it to turn it.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFHFFFFWHWFW",
          "WFHFFFFFHWFW",
          "WFHFHHHFFWFW",
          "WWWFFFFFFFFW",
          "WFFFFWFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 8,
            "y": 4,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 4,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 9,
            "y": 5,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 5,
            "y": 1
          }
        ]
      }
    ]
  },
  {
    "id": 6,
    "name": "Night Shift",
    "hint": "Two arrows to place. Drag to move, tap to turn — Sam keeps walking.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFHFFFFWWW",
          "WFFFHFFHHWHW",
          "WFFFHWWHHFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 9,
            "y": 5,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 6,
            "y": 3,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 1,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 1,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 5,
            "y": 3
          }
        ]
      }
    ]
  },
  {
    "id": 7,
    "name": "Loose Boards",
    "hint": "Gray pieces are fixed. Sam can only cross a bridge along its planks.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WWFFFFFFFFFW",
          "WFFFWWWFFFHW",
          "WHHHFFFFFFHW",
          "WFFFFFFHFHFW",
          "WFWWWFHHFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 4,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 4,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 1,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 7,
            "y": 4,
            "dir": "H",
            "fixed": true
          },
          {
            "type": "exit",
            "x": 3,
            "y": 1
          }
        ]
      }
    ]
  },
  {
    "id": 8,
    "name": "Rickety Route",
    "hint": "Fix the pieces in the order Sam will reach them.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFHFWFWW",
          "WFFFHFHFFFFW",
          "WFWFHHHFFFFW",
          "WFWWHFHHFFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 1,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 1,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 5,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 9,
            "y": 2,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 5,
            "y": 3,
            "dir": "H",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 10,
            "y": 3
          }
        ]
      }
    ]
  },
  {
    "id": 9,
    "name": "Conveyor",
    "hint": "Belts slide Sam one square their way without turning him.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFWWWFFFFFFW",
          "WFHHWFFFFFFW",
          "WHHHWFFFFFFW",
          "WFFFWFFFFFFW",
          "WFFFFFFHHFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 10,
            "y": 4,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 4,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 5,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "belt",
            "x": 6,
            "y": 4,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "exit",
            "x": 1,
            "y": 5
          }
        ]
      }
    ]
  },
  {
    "id": 10,
    "name": "Plank by Plank",
    "hint": "Two bridges and an arrow. Watch the gaps.",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFHFW",
          "WFFFFFFFFHHW",
          "WFFHHHHHHHHW",
          "WFFFFHFFWFWW",
          "WFFFFFFFFWFW",
          "WFFHFFFFWWFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 8,
            "y": 1,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 1,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 4,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 2,
            "y": 3,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 6,
            "y": 6,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 5,
            "y": 4,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 2,
            "y": 5,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 1,
            "y": 6
          }
        ]
      }
    ]
  },
  {
    "id": 11,
    "name": "Crusher",
    "hint": "The press slams down every other step. Sam must pass while it's up.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFWFFFFFHHHW",
          "WFWFFFFFFFFW",
          "WFWFFFHHHHHW",
          "WFFFFFFFFWWW",
          "WFFFFFFFFWWW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 10,
            "y": 2,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 6,
            "y": 4,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 5,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 5,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "press",
            "x": 1,
            "y": 3,
            "fixed": true
          },
          {
            "type": "exit",
            "x": 1,
            "y": 1
          }
        ]
      }
    ]
  },
  {
    "id": 12,
    "name": "Night Lift",
    "hint": "Get Sam into the elevator, then guide him out upstairs.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFHHHHHFFW",
          "WFHFFWWWWWFW",
          "WFHFFFFFFFFW",
          "WFHFFFFFWFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 10,
            "y": 1,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 4,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 5,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "elevator",
            "x": 5,
            "y": 5,
            "toFloor": 1,
            "toX": 3,
            "toY": 1,
            "toDir": "E"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFHFFW",
          "WFWWWFHHFFFW",
          "WFHHFFHHFFFW",
          "WHFFFFFFFFFW",
          "WHFFFFWWWFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 3,
            "y": 1,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 9,
            "y": 3,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 4,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 8,
            "y": 1,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 4,
            "y": 4
          }
        ]
      }
    ]
  },
  {
    "id": 13,
    "name": "Shove",
    "hint": "Pushers fire every other step and shove Sam sideways.",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WHFFFFFFFFFW",
          "WHHFFFFWFFFW",
          "WHHFFFFFFHFW",
          "WFHHHFFWFFFW",
          "WFFFFFFWFFFW",
          "WFFFWFFWFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 5,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 3,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 1,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 1,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "pusher",
            "x": 5,
            "y": 2,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "exit",
            "x": 10,
            "y": 5
          }
        ]
      }
    ]
  },
  {
    "id": 14,
    "name": "Drift",
    "hint": "A belt and a bridge — where does Sam end up?",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFWHHFFW",
          "WFHFFHWHHFHW",
          "WFFWFFWFWWHW",
          "WFFFFFFHHFFW",
          "WFFFFFFFHFFW",
          "WFFFFFFFFHFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 6,
            "y": 4,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 5,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 6,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 9,
            "y": 2,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 6,
            "y": 5,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "belt",
            "x": 1,
            "y": 4,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 4,
            "y": 1,
            "dir": "H",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 9,
            "y": 5
          }
        ]
      }
    ]
  },
  {
    "id": 15,
    "name": "Pressure",
    "hint": "Mind the press, and the gap.",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WWWWFFFFFHHW",
          "WHFFFWWWHHFW",
          "WHFFHFFFFFFW",
          "WHFFFFHHHFFW",
          "WFHHFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 5,
            "y": 4,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 4,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 2,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 4,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 1,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "press",
            "x": 7,
            "y": 6,
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 4,
            "y": 4,
            "dir": "H",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 6,
            "y": 1
          }
        ]
      }
    ]
  },
  {
    "id": 16,
    "name": "Penthouse",
    "hint": "Two floors. The pieces reset when Sam changes floor.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFHHHFW",
          "WFFFFFFWFFFW",
          "WFHHFFFFFWWW",
          "WFFFFFFFFFFW",
          "WHHFFFWFFWFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 6,
            "y": 1,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 1,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 2,
            "y": 4,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 9,
            "y": 2,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "belt",
            "x": 8,
            "y": 3,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "elevator",
            "x": 7,
            "y": 5,
            "toFloor": 1,
            "toX": 1,
            "toY": 2,
            "toDir": "E"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFFW",
          "WFFFFFFHFHFW",
          "WFHFFWWFFFFW",
          "WFHWWFFFFFFW",
          "WFHWWFFHHHFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 1,
            "y": 2,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 2,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 6,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 1,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 7,
            "y": 2,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 10,
            "y": 6
          }
        ]
      }
    ]
  },
  {
    "id": 17,
    "name": "Nudge",
    "hint": "Let the pusher do some of the work.",
    "floors": [
      {
        "cols": 12,
        "rows": 9,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFHHFFHFFFW",
          "WHHHHFFFFFFW",
          "WHHWWFFFFHFW",
          "WFFFFFFFFWFW",
          "WFHFFFHHFFFW",
          "WFWFFFFFFFFW",
          "WFFFWWWFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 5,
            "y": 6,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 6,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 2,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 3,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 7,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 5,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "pusher",
            "x": 6,
            "y": 2,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 8,
            "y": 5,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 1,
            "y": 7
          }
        ]
      }
    ]
  },
  {
    "id": 18,
    "name": "Clockwork",
    "hint": "Four pieces. Count the steps to the press.",
    "floors": [
      {
        "cols": 12,
        "rows": 9,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFFWW",
          "WFFFFFFFFFWW",
          "WHFFFFHFHFWW",
          "WHFFFFFFHFFW",
          "WHHFHHHFHFFW",
          "WHHFFFFHFWWW",
          "WHFFFFFFFWWW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 7,
            "y": 2,
            "dir": "S"
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 7,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 7,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 2,
            "y": 1,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 2,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 9,
            "y": 4,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 7,
            "y": 6,
            "dir": "V",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 4,
            "y": 5,
            "dir": "V",
            "fixed": true
          },
          {
            "type": "press",
            "x": 6,
            "y": 1,
            "fixed": true
          },
          {
            "type": "exit",
            "x": 10,
            "y": 4
          }
        ]
      }
    ]
  },
  {
    "id": 19,
    "name": "Factory Floor",
    "hint": "Belts, presses and pushers across two floors.",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFHHHHFFFFFW",
          "WFFFFFWWFFFW",
          "WFFFFFHFFFFW",
          "WFFFFFFFHFFW",
          "WFFFFFFFHFFW",
          "WWFFFWWFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 2,
            "y": 5,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 5,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 6,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 2,
            "y": 6,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 4,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "press",
            "x": 9,
            "y": 4,
            "fixed": true
          },
          {
            "type": "belt",
            "x": 9,
            "y": 3,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "elevator",
            "x": 8,
            "y": 1,
            "toFloor": 1,
            "toX": 5,
            "toY": 2,
            "toDir": "E"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WHHFFFFFFFFW",
          "WWFHFFFFFHFW",
          "WWFFFFWHHHFW",
          "WFFFFFWHHHFW",
          "WWWFFFFFFHFW",
          "WFFFFFFFFHHW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 5,
            "y": 2,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 2,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 3,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 1,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 4,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 9,
            "y": 2,
            "dir": "H",
            "fixed": true
          },
          {
            "type": "pusher",
            "x": 4,
            "y": 4,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "exit",
            "x": 3,
            "y": 6
          }
        ]
      }
    ]
  },
  {
    "id": 20,
    "name": "Assembly Line",
    "hint": "Everything moves. Keep up.",
    "floors": [
      {
        "cols": 12,
        "rows": 9,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFHHHFFFWWW",
          "WFFFHHFHWFFW",
          "WFFFHHFFWFFW",
          "WFHHHFFFFFFW",
          "WFHWWFFFFFHW",
          "WFHWWFFFFFFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 2,
            "y": 7,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 7,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 4,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 9,
            "y": 4,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 2,
            "y": 2,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 4,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "belt",
            "x": 8,
            "y": 5,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 10,
            "y": 2,
            "dir": "H",
            "fixed": false
          },
          {
            "type": "press",
            "x": 10,
            "y": 4,
            "fixed": true
          },
          {
            "type": "exit",
            "x": 10,
            "y": 3
          }
        ]
      }
    ]
  },
  {
    "id": 21,
    "name": "Rush Hour",
    "hint": "Pushers, belts and bridges all at once.",
    "floors": [
      {
        "cols": 12,
        "rows": 9,
        "cells": [
          "WWWWWWWWWWWW",
          "WHFFFFFFFFFW",
          "WHFFFFFFFWWW",
          "WHFFHHHHFHHW",
          "WWHFFFWFFFFW",
          "WWFFFFFFFFFW",
          "WWHFFWFFFFFW",
          "WFHWFFFFFHFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 3,
            "y": 6,
            "dir": "N"
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 1,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 1,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 6,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 6,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 2,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "pusher",
            "x": 8,
            "y": 4,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "belt",
            "x": 9,
            "y": 5,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 10,
            "y": 4,
            "dir": "H",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 10,
            "y": 7
          }
        ]
      }
    ]
  },
  {
    "id": 22,
    "name": "The Tower",
    "hint": "Three floors to the top.",
    "floors": [
      {
        "cols": 12,
        "rows": 7,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFHHHFFW",
          "WFFFFFFFFFFW",
          "WFFFFFHFFFFW",
          "WFWWWFFWHHHW",
          "WFFWWFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 10,
            "y": 5,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 3,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 1,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 1,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "belt",
            "x": 5,
            "y": 5,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "elevator",
            "x": 1,
            "y": 5,
            "toFloor": 1,
            "toX": 9,
            "toY": 4,
            "toDir": "W"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFHFFWFFFFFW",
          "WFFFFWFFHHFW",
          "WFFFFWHFHHFW",
          "WFWFHFFFFFFW",
          "WFFFFWWFFFFW",
          "WFFFFFFFHHHW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 9,
            "y": 4,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 3,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 6,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 5,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 4,
            "y": 4,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "elevator",
            "x": 1,
            "y": 2,
            "toFloor": 2,
            "toX": 2,
            "toY": 4,
            "toDir": "E"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WHHFFFFFFFFW",
          "WFFWWWFFFFFW",
          "WHHHFFFFHHFW",
          "WWFFFFFFHWFW",
          "WFFFHFFFFFFW",
          "WHHHFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 2,
            "y": 4,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 6,
            "y": 4,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 2,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 6,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 3,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "press",
            "x": 10,
            "y": 4,
            "fixed": true
          },
          {
            "type": "pusher",
            "x": 10,
            "y": 1,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "exit",
            "x": 3,
            "y": 1
          }
        ]
      }
    ]
  },
  {
    "id": 23,
    "name": "Tightrope",
    "hint": "Two bridges, a pusher, and no room for error.",
    "floors": [
      {
        "cols": 12,
        "rows": 9,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFHHW",
          "WFFFFFWFFHHW",
          "WHFFHHWWWFFW",
          "WFFFFFWHHFFW",
          "WFFFFFFHFFFW",
          "WFWFFHHHFFFW",
          "WFFFFFFHFWFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 7,
            "y": 1,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 1,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 4,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 2,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 7,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 5,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 1,
            "y": 3,
            "dir": "V",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 3,
            "y": 7,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "pusher",
            "x": 8,
            "y": 7,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "exit",
            "x": 9,
            "y": 4
          }
        ]
      }
    ]
  },
  {
    "id": 24,
    "name": "Wake Up!",
    "hint": "Three floors, every trick. Get Sam home.",
    "floors": [
      {
        "cols": 12,
        "rows": 8,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFHHWWFW",
          "WFFFFFHHFFFW",
          "WFHFWHFHHHFW",
          "WFFFWFFFFFFW",
          "WFFFWFFFHHFW",
          "WFFFFFFFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 10,
            "y": 4,
            "dir": "W"
          },
          {
            "type": "arrow",
            "x": 5,
            "y": 5,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 6,
            "y": 6,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 3,
            "y": 1,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 2,
            "y": 6,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "belt",
            "x": 6,
            "y": 4,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 5,
            "y": 3,
            "dir": "H",
            "fixed": false
          },
          {
            "type": "elevator",
            "x": 1,
            "y": 5,
            "toFloor": 1,
            "toX": 2,
            "toY": 7,
            "toDir": "N"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 9,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFFFFFFHHW",
          "WFFFFHFFFHFW",
          "WFFWWFFFFHFW",
          "WWFHFWFFFFFW",
          "WWFHFWHHHFFW",
          "WWFHFFFFFFFW",
          "WFFFFFFHHHFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 2,
            "y": 7,
            "dir": "N"
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 1,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 1,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 7,
            "y": 4,
            "dir": "E",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 3,
            "dir": "N",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 2,
            "dir": "E",
            "fixed": false
          },
          {
            "type": "pusher",
            "x": 2,
            "y": 2,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "press",
            "x": 7,
            "y": 3,
            "fixed": true
          },
          {
            "type": "elevator",
            "x": 8,
            "y": 6,
            "toFloor": 2,
            "toX": 5,
            "toY": 6,
            "toDir": "E"
          }
        ]
      },
      {
        "cols": 12,
        "rows": 9,
        "cells": [
          "WWWWWWWWWWWW",
          "WFFFWFWFFFFW",
          "WFFFFFWFFFFW",
          "WFFHFFFFFHHW",
          "WWWWFFFHHFFW",
          "WFFWFHHHFWFW",
          "WHHWFFFFFFFW",
          "WHHFHHHFFFFW",
          "WWWWWWWWWWWW"
        ],
        "pieces": [
          {
            "type": "start",
            "x": 5,
            "y": 6,
            "dir": "E"
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 6,
            "dir": "N",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 10,
            "y": 1,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 8,
            "y": 1,
            "dir": "S",
            "fixed": true
          },
          {
            "type": "arrow",
            "x": 4,
            "y": 6,
            "dir": "S",
            "fixed": false
          },
          {
            "type": "arrow",
            "x": 1,
            "y": 5,
            "dir": "W",
            "fixed": false
          },
          {
            "type": "bridge",
            "x": 10,
            "y": 3,
            "dir": "V",
            "fixed": true
          },
          {
            "type": "belt",
            "x": 8,
            "y": 3,
            "dir": "W",
            "fixed": true
          },
          {
            "type": "bridge",
            "x": 3,
            "y": 3,
            "dir": "V",
            "fixed": false
          },
          {
            "type": "exit",
            "x": 1,
            "y": 1
          }
        ]
      }
    ]
  }
];
