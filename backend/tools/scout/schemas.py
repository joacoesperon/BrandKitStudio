from pydantic import BaseModel
from typing import Optional

class ScoutRunRequest(BaseModel):
    prompt: str = "Generate organic content for Instagram this week"
 
class ScoutOutputFile(BaseModel):
    filename: str
    content: str